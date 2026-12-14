/**
 * MusicXML (.xml, .musicxml) & Compressed MusicXML (.mxl) Parser for Maestro Kuba.
 * Supports MuseScore exports:
 * - Uncompressed XML and ZIP-compressed .mxl archives (via native Web DecompressionStream)
 * - Two-staff piano parts (<staff>1</staff> = Right Hand, <staff>2</staff> = Left Hand)
 *   as well as split two-part scores or multi-part scores containing a Piano part
 * - Polyphonic voices (<backup>, <forward>, <chord/>)
 * - Tied notes (<tie type="start"/> / <tie type="stop"/>) merged cleanly so Wait Mode
 *   never forces re-striking sustained tied notes across barlines
 * - Exact diatonic spelling (sharps ♯ & flats ♭) for accurate staff line placement
 * - Fingerings (<technical><fingering>1..5</fingering></technical>), tempo, and time signatures
 */

const STEP_TO_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const STEP_TO_DIATONIC = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };

const BEAT_UNIT_MULTIPLIER = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25,
  '32nd': 0.125,
};

/**
 * Unzips a compressed .mxl ArrayBuffer in pure browser JS using Central Directory
 * entries and native DecompressionStream('deflate-raw'), returning the root MusicXML string.
 */
export async function extractXmlFromMxl(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 scanning backward from end
  let eocdOffset = -1;
  const minSearch = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minSearch; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Soubor .mxl není platný ZIP archiv.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const entries = new Map(); // path -> { compression, compressedBytes }
  let ptr = cdOffset;
  const decoderUtf8 = new TextDecoder('utf-8');

  for (let idx = 0; idx < totalEntries && ptr + 46 <= bytes.length; idx++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const compression = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoderUtf8.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (localHeaderOffset + 30 <= bytes.length && view.getUint32(localHeaderOffset, true) === 0x04034b50) {
      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressedBytes = bytes.subarray(dataStart, dataStart + compSize);
      entries.set(fileName, { compression, compressedBytes });
    }
  }

  const readEntryText = async (entry) => {
    let rawBytes;
    if (entry.compression === 0) {
      rawBytes = entry.compressedBytes;
    } else if (entry.compression === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Prohlížeč nepodporuje rozbalení .mxl — exportuj prosím nekomprimované .musicxml.');
      }
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([entry.compressedBytes]).stream().pipeThrough(ds);
      const outBuf = await new Response(stream).arrayBuffer();
      rawBytes = new Uint8Array(outBuf);
    } else {
      throw new Error(`Nepodporovaná komprese v .mxl (metoda ${entry.compression}).`);
    }
    return decodeXmlBytes(rawBytes);
  };

  // 1. Check META-INF/container.xml for official <rootfile full-path="...">
  let targetPath = null;
  const containerEntry = entries.get('META-INF/container.xml');
  if (containerEntry) {
    try {
      const containerXml = await readEntryText(containerEntry);
      const doc = new DOMParser().parseFromString(containerXml, 'application/xml');
      const rootFileEl = doc.querySelector('rootfile');
      const fullPath = rootFileEl?.getAttribute('full-path');
      if (fullPath && entries.has(fullPath)) {
        targetPath = fullPath;
      }
    } catch {
      // Fallback to scanning .xml entries below
    }
  }

  // 2. Fallback: first .xml / .musicxml outside META-INF
  if (!targetPath) {
    for (const path of entries.keys()) {
      if (!path.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(path)) {
        targetPath = path;
        break;
      }
    }
  }

  if (!targetPath || !entries.has(targetPath)) {
    throw new Error('Uvnitř archivu .mxl nebyl nalezen žádný soubor s notami (.xml).');
  }

  return readEntryText(entries.get(targetPath));
}

export function decodeXmlBytes(uint8) {
  if (uint8.length >= 2) {
    if (uint8[0] === 0xff && uint8[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(uint8);
    }
    if (uint8[0] === 0xfe && uint8[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(uint8);
    }
  }
  return new TextDecoder('utf-8').decode(uint8);
}

/**
 * Parses a File (.xml, .musicxml, or .mxl) into Maestro Kuba's internal song format.
 */
export async function parseMusicXmlFile(file) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const isZip =
    /\.mxl$/i.test(file.name) ||
    (bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04);

  const xmlText = isZip ? await extractXmlFromMxl(buf) : decodeXmlBytes(bytes);
  const baseTitle = file.name.replace(/\.(musicxml|mxl|xml)$/i, '').trim();
  return parseMusicXmlString(xmlText, baseTitle);
}

/**
 * Parses a raw MusicXML string into { id, title, bpm, timeSignature, steps, isCustom: true }.
 */
export function parseMusicXmlString(xmlText, fallbackTitle = 'Vlastní skladba') {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  const parserErr = doc.querySelector('parsererror');
  if (parserErr) {
    throw new Error('Soubor není platný XML dokument.');
  }

  let root = doc.documentElement;
  if (!root || (root.nodeName !== 'score-partwise' && root.nodeName !== 'score-timewise')) {
    throw new Error('Tento XML soubor není notový zápis ve formátu MusicXML.');
  }

  if (root.nodeName === 'score-timewise') {
    root = convertTimewiseToPartwise(doc, root);
  }

  // 1. Metadata: Title & Composer
  const title = extractScoreTitle(doc, fallbackTitle);
  const bpm = extractScoreTempo(doc);
  const timeSignature = extractFirstTimeSignature(doc);

  // 2. Select Piano part(s)
  const selectedParts = selectPianoParts(doc, root);
  if (selectedParts.length === 0) {
    throw new Error('V souboru MusicXML nebyl nalezen žádný hudební part.');
  }

  // 3. Extract timed note events across all measures
  // 96 ticks per quarter note divides cleanly by 2, 3, 4, 6, 8, 12, 16, 24, 32 (exact for both 16ths and triplets!)
  const rawEvents = [];
  const quantize = (q) => Math.round(q * 96) / 96;

  selectedParts.forEach(({ partEl, defaultHandMode }) => {
    let divisions = 1;
    let currentTimeSig = [...timeSignature];
    const staffClefSign = new Map(); // staffNum -> 'G' | 'F'
    let globalMeasureStartQ = 0;
    const activeTies = new Map(); // `${hand}:${midi}` -> event reference

    const measureEls = Array.from(partEl.children).filter((el) => el.tagName === 'measure');

    measureEls.forEach((measureEl, mIdx) => {
      const measureNum = mIdx + 1;
      let cursorDiv = 0;
      let lastChordStartDiv = 0;
      let maxCursorDiv = 0;

      for (const child of measureEl.children) {
        const tag = child.tagName;

        if (tag === 'attributes') {
          const divText = child.querySelector('divisions')?.textContent;
          if (divText && Number(divText) > 0) {
            divisions = Number(divText);
          }
          const beatsText = child.querySelector('time > beats')?.textContent;
          const beatTypeText = child.querySelector('time > beat-type')?.textContent;
          if (beatsText && beatTypeText) {
            currentTimeSig = [Number(beatsText) || 4, Number(beatTypeText) || 4];
          }
          for (const clefEl of child.querySelectorAll('clef')) {
            const num = Number(clefEl.getAttribute('number') || '1');
            const sign = clefEl.querySelector('sign')?.textContent?.trim();
            if (sign) staffClefSign.set(num, sign);
          }
        } else if (tag === 'backup') {
          const dur = Number(child.querySelector('duration')?.textContent || '0');
          cursorDiv = Math.max(0, cursorDiv - dur);
        } else if (tag === 'forward') {
          const dur = Number(child.querySelector('duration')?.textContent || '0');
          cursorDiv += dur;
          if (cursorDiv > maxCursorDiv) maxCursorDiv = cursorDiv;
        } else if (tag === 'note') {
          // Skip grace notes (ornaments with 0 rhythmic duration) and cue-only notes
          if (child.querySelector('grace')) continue;

          const isChord = Boolean(child.querySelector('chord'));
          const durDiv = Number(child.querySelector('duration')?.textContent || '0');
          const onsetDiv = isChord ? lastChordStartDiv : cursorDiv;

          if (!isChord) {
            lastChordStartDiv = cursorDiv;
            cursorDiv += durDiv;
            if (cursorDiv > maxCursorDiv) maxCursorDiv = cursorDiv;
          }

          // Rests advance the timeline cursor without emitting playable keys
          if (child.querySelector('rest')) continue;

          const pitchEl = child.querySelector('pitch');
          if (!pitchEl) continue; // Ignore unpitched percussion

          const stepLetter = pitchEl.querySelector('step')?.textContent?.trim()?.toUpperCase();
          const octaveText = pitchEl.querySelector('octave')?.textContent?.trim();
          if (!stepLetter || !(stepLetter in STEP_TO_PC) || octaveText === undefined) continue;

          const alter = Number(pitchEl.querySelector('alter')?.textContent || '0');
          const octave = Number(octaveText);
          const midi = (octave + 1) * 12 + STEP_TO_PC[stepLetter] + Math.round(alter);
          if (midi < 21 || midi > 108) continue; // Clamp to 88-key Yamaha P-45 piano range

          const staffNum = Number(child.querySelector('staff')?.textContent || '1');
          let hand = 'right';
          if (defaultHandMode === 'left') {
            hand = 'left';
          } else if (defaultHandMode === 'right') {
            hand = 'right';
          } else if (staffNum >= 2) {
            hand = 'left';
          } else if (staffClefSign.get(staffNum) === 'F') {
            hand = 'left';
          }

          const noteBeats = Math.max(0.125, quantize(durDiv / divisions));
          const onsetQ = quantize(globalMeasureStartQ + onsetDiv / divisions);

          // Check ties (<tie type="start|stop"/> or <notations><tied type="start|stop"/>)
          let tieStart = false;
          let tieStop = false;
          for (const t of child.querySelectorAll('tie, tied')) {
            const tType = t.getAttribute('type');
            if (tType === 'start') tieStart = true;
            if (tType === 'stop') tieStop = true;
          }

          const tieKey = `${hand}:${midi}`;
          if (tieStop && activeTies.has(tieKey)) {
            const prevEvent = activeTies.get(tieKey);
            prevEvent.beats = quantize(prevEvent.beats + noteBeats);
            if (!tieStart) {
              activeTies.delete(tieKey);
            }
            continue;
          }

          // Extract optional fingering (1..5)
          let finger = null;
          const fingeringText = child.querySelector('fingering')?.textContent?.trim();
          if (fingeringText) {
            const fMatch = /[1-5]/.exec(fingeringText);
            if (fMatch) finger = Number(fMatch[0]);
          }

          // Preserve true diatonic staff position & accidental symbol (♯ / ♭)
          const stepFromC4 = (octave - 4) * 7 + STEP_TO_DIATONIC[stepLetter];
          let accidental = null;
          let pitchLabel = stepLetter;
          if (alter >= 1) {
            accidental = alter >= 2 ? '♯♯' : '♯';
            pitchLabel = `${stepLetter}${accidental}`;
          } else if (alter <= -1) {
            accidental = alter <= -2 ? '♭♭' : '♭';
            pitchLabel = `${stepLetter}${accidental}`;
          }

          const eventObj = {
            onsetQ,
            measure: measureNum,
            midi,
            name: `${pitchLabel}${octave}`,
            pitchLabel,
            stepFromC4,
            accidental,
            hand,
            finger,
            beats: noteBeats,
          };

          rawEvents.push(eventObj);

          if (tieStart) {
            activeTies.set(tieKey, eventObj);
          } else {
            activeTies.delete(tieKey);
          }
        }
      }

      // Advance global measure start by actual measure content or nominal time signature length
      const nominalMeasureQ = (currentTimeSig[0] * 4) / currentTimeSig[1];
      const actualMeasureQ = maxCursorDiv > 0 ? maxCursorDiv / divisions : nominalMeasureQ;
      globalMeasureStartQ = quantize(globalMeasureStartQ + actualMeasureQ);
    });
  });

  if (rawEvents.length === 0) {
    throw new Error('Soubor MusicXML neobsahuje žádné hratelné klavírní noty.');
  }

  // 4. Group simultaneous note events into ordered Wait Mode / Playback steps
  rawEvents.sort((a, b) => a.onsetQ - b.onsetQ || a.midi - b.midi);

  const stepMap = new Map(); // onsetQ -> { onsetQ, measure, notes: [] }
  for (const ev of rawEvents) {
    let bucket = stepMap.get(ev.onsetQ);
    if (!bucket) {
      bucket = {
        onsetQ: ev.onsetQ,
        measure: ev.measure,
        notes: [],
      };
      stepMap.set(ev.onsetQ, bucket);
    }

    // Deduplicate identical (hand, midi) unison notes at the exact same timestamp
    const existing = bucket.notes.find((n) => n.midi === ev.midi && n.hand === ev.hand);
    if (existing) {
      if (ev.beats > existing.beats) existing.beats = ev.beats;
      if (!existing.finger && ev.finger) existing.finger = ev.finger;
    } else {
      bucket.notes.push({
        midi: ev.midi,
        name: ev.name,
        pitchLabel: ev.pitchLabel,
        stepFromC4: ev.stepFromC4,
        accidental: ev.accidental,
        hand: ev.hand,
        finger: ev.finger,
        beats: ev.beats,
      });
    }
  }

  const orderedBuckets = Array.from(stepMap.values()).sort((a, b) => a.onsetQ - b.onsetQ);

  // Normalize measure numbers sequentially starting from 1 so Loop dropdowns are clean
  const uniqueRawMeasures = Array.from(new Set(orderedBuckets.map((b) => b.measure))).sort(
    (a, b) => a - b
  );
  const measureRemap = new Map();
  uniqueRawMeasures.forEach((rawM, idx) => measureRemap.set(rawM, idx + 1));

  const steps = orderedBuckets.map((bucket, idx) => {
    const nextBucket = orderedBuckets[idx + 1];
    let deltaBeats = nextBucket
      ? quantize(nextBucket.onsetQ - bucket.onsetQ)
      : Math.max(...bucket.notes.map((n) => n.beats || 1));

    // Clamp overly long empty multi-bar rests between attacks to max 4 beats so playback never stalls
    deltaBeats = Math.min(6, Math.max(0.125, deltaBeats));

    return {
      measure: measureRemap.get(bucket.measure) || 1,
      beats: deltaBeats,
      notes: bucket.notes,
    };
  });

  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    bpm,
    timeSignature,
    steps,
    isCustom: true,
  };
}

function extractScoreTitle(doc, fallbackTitle) {
  const workTitle = doc.querySelector('work > work-title')?.textContent?.trim();
  const movementTitle = doc.querySelector('movement-title')?.textContent?.trim();

  let creditTitle = '';
  let creditComposer = '';
  for (const credit of doc.querySelectorAll('credit')) {
    const cType = credit.getAttribute('credit-type')?.toLowerCase() || '';
    const words = credit.querySelector('credit-words')?.textContent?.trim() || '';
    if (!words) continue;
    if (cType === 'title' && !creditTitle) creditTitle = words;
    if (cType === 'composer' && !creditComposer) creditComposer = words;
  }

  const creatorComposer = doc
    .querySelector('identification > creator[type="composer"]')
    ?.textContent?.trim();

  const mainTitle = workTitle || movementTitle || creditTitle || fallbackTitle;
  const composer = creatorComposer || creditComposer || '';

  // Clean single-line formatting
  const cleanTitle = mainTitle.replace(/\s+/g, ' ').trim();
  const cleanComposer = composer.replace(/\s+/g, ' ').trim();

  if (cleanComposer && !cleanTitle.toLowerCase().includes(cleanComposer.toLowerCase())) {
    return `${cleanTitle} — ${cleanComposer}`;
  }
  return cleanTitle;
}

function extractScoreTempo(doc) {
  // 1. Direct <sound tempo="120"/> (MusicXML standard: always in quarter notes per minute)
  for (const soundEl of doc.querySelectorAll('sound[tempo]')) {
    const val = Number(soundEl.getAttribute('tempo'));
    if (val >= 20 && val <= 320) {
      return Math.round(val);
    }
  }

  // 2. <metronome><beat-unit>quarter</beat-unit><per-minute>100</per-minute></metronome>
  const metro = doc.querySelector('metronome');
  if (metro) {
    const unit = metro.querySelector('beat-unit')?.textContent?.trim()?.toLowerCase() || 'quarter';
    const isDotted = Boolean(metro.querySelector('beat-unit-dot'));
    const perMinText = metro.querySelector('per-minute')?.textContent || '';
    const perMin = Number((/[\d.]+/.exec(perMinText) || [])[0]);
    if (perMin >= 15 && perMin <= 320) {
      let mult = BEAT_UNIT_MULTIPLIER[unit] || 1;
      if (isDotted) mult *= 1.5;
      return Math.max(30, Math.min(260, Math.round(perMin * mult)));
    }
  }

  return 96;
}

function extractFirstTimeSignature(doc) {
  const timeEl = doc.querySelector('attributes > time');
  if (timeEl) {
    const b = Number(timeEl.querySelector('beats')?.textContent);
    const bt = Number(timeEl.querySelector('beat-type')?.textContent);
    if (b > 0 && bt > 0) {
      return [b, bt];
    }
  }
  return [4, 4];
}

function selectPianoParts(doc, root) {
  const partEls = Array.from(root.children).filter((el) => el.tagName === 'part');
  if (partEls.length === 0) return [];

  if (partEls.length === 1) {
    return [{ partEl: partEls[0], defaultHandMode: 'auto' }];
  }

  // Build metadata map from <part-list><score-part id="...">
  const partMeta = new Map();
  for (const sp of doc.querySelectorAll('part-list > score-part')) {
    const id = sp.getAttribute('id');
    const name =
      `${sp.querySelector('part-name')?.textContent || ''} ${
        sp.querySelector('instrument-name')?.textContent || ''
      }`
        .trim()
        .toLowerCase();
    partMeta.set(id, name);
  }

  // Check if there is an explicit 2-staff Piano part (e.g. in a Vocal + Piano score)
  const twoStaffPiano = partEls.find((p) => {
    const staves = Number(p.querySelector('attributes > staves')?.textContent || '1');
    const metaName = partMeta.get(p.getAttribute('id')) || '';
    return staves >= 2 && /piano|klav|keyb|pno|grand|^$/i.test(metaName);
  });
  if (twoStaffPiano) {
    return [{ partEl: twoStaffPiano, defaultHandMode: 'auto' }];
  }

  const anyTwoStaff = partEls.find(
    (p) => Number(p.querySelector('attributes > staves')?.textContent || '1') >= 2
  );
  if (anyTwoStaff) {
    return [{ partEl: anyTwoStaff, defaultHandMode: 'auto' }];
  }

  // If score has exactly 2 single-staff parts (common when RH and LH are exported as 2 parts)
  if (partEls.length === 2) {
    return [
      { partEl: partEls[0], defaultHandMode: 'right' },
      { partEl: partEls[1], defaultHandMode: 'left' },
    ];
  }

  // Fallback: first part matching piano, or first part
  const namedPiano = partEls.find((p) =>
    /piano|klav|keyb|pno/i.test(partMeta.get(p.getAttribute('id')) || '')
  );
  return [{ partEl: namedPiano || partEls[0], defaultHandMode: 'auto' }];
}

function convertTimewiseToPartwise(doc, timewiseRoot) {
  const partwise = doc.createElement('score-partwise');
  const partMap = new Map();

  for (const child of Array.from(timewiseRoot.children)) {
    if (child.tagName !== 'measure') {
      partwise.appendChild(child.cloneNode(true));
      continue;
    }
    const mNum = child.getAttribute('number') || '1';
    for (const partChild of Array.from(child.children)) {
      if (partChild.tagName !== 'part') continue;
      const pid = partChild.getAttribute('id') || 'P1';
      if (!partMap.has(pid)) {
        const newPart = doc.createElement('part');
        newPart.setAttribute('id', pid);
        partMap.set(pid, newPart);
        partwise.appendChild(newPart);
      }
      const newMeasure = doc.createElement('measure');
      newMeasure.setAttribute('number', mNum);
      for (const inner of Array.from(partChild.children)) {
        newMeasure.appendChild(inner.cloneNode(true));
      }
      partMap.get(pid).appendChild(newMeasure);
    }
  }
  return partwise;
}
