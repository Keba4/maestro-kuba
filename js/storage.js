/**
 * Persistent Local Song Library for Maestro Kuba.
 * Stores uploaded MusicXML songs in IndexedDB (supporting hundreds of full-length scores
 * directly inside Samsung Galaxy Tab S6 Lite Chrome) with automatic localStorage fallback.
 */

const DB_NAME = 'maestro_kuba_library';
const DB_VERSION = 1;
const STORE_SONGS = 'custom_songs';
const FALLBACK_KEY = 'maestro_kuba_custom_songs_v1';
const LAST_SONG_KEY = 'maestro_kuba_last_song_id';

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SONGS)) {
        db.createObjectStore(STORE_SONGS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function loadCustomSongs() {
  try {
    const db = await openDatabase();
    const songs = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SONGS, 'readonly');
      const store = tx.objectStore(STORE_SONGS);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return songs.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  } catch {
    try {
      const raw = localStorage.getItem(FALLBACK_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
}

export async function saveCustomSong(song) {
  const existing = await loadCustomSongs();
  // If user re-uploads an updated version of a custom song with the exact same title, replace it cleanly
  const sameTitle = existing.find(
    (s) => s.title.trim().toLowerCase() === song.title.trim().toLowerCase()
  );
  const record = {
    ...song,
    id: sameTitle ? sameTitle.id : song.id,
    isCustom: true,
    savedAt: Date.now(),
  };

  try {
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SONGS, 'readwrite');
      tx.objectStore(STORE_SONGS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const filtered = existing.filter((s) => s.id !== record.id);
    filtered.unshift(record);
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(filtered));
    } catch {
      // Ignore quota exceeded on fallback
    }
  }

  return record;
}

export async function deleteCustomSong(songId) {
  try {
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SONGS, 'readwrite');
      tx.objectStore(STORE_SONGS).delete(songId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    try {
      const existing = await loadCustomSongs();
      const filtered = existing.filter((s) => s.id !== songId);
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(filtered));
    } catch {
      // Ignore
    }
  }
}

export function getLastSelectedSongId() {
  try {
    return localStorage.getItem(LAST_SONG_KEY);
  } catch {
    return null;
  }
}

export function setLastSelectedSongId(songId) {
  try {
    if (songId) {
      localStorage.setItem(LAST_SONG_KEY, songId);
    }
  } catch {
    // Ignore
  }
}
