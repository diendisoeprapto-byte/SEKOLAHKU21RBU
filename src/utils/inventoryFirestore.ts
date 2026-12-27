import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { db, guardReadOnlyFirestore, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused } from './firebase';
import { InventoryItem } from '../types';
import { getActiveSchoolNpsn, SCHOOLS_COLLECTION } from './examAnswerKeyFirestore';

export const INVENTORY_SUBCOLLECTION = 'inventory_items';

export function getInventoryCollectionRef(npsn?: string) {
  const tenant = getActiveSchoolNpsn(npsn);
  return collection(db, SCHOOLS_COLLECTION, tenant, INVENTORY_SUBCOLLECTION);
}

export function subscribeToInventoryItems(npsn: string | undefined, callback: (items: InventoryItem[]) => void) {
  const tenant = getActiveSchoolNpsn(npsn);
  const colRef = collection(db, SCHOOLS_COLLECTION, tenant, INVENTORY_SUBCOLLECTION);
  let cancelled = false;
  if (isFirestoreQuotaPaused()) return () => {};
  void getDocs(colRef)
    .then((snapshot) => {
      if (cancelled) return;
      const list: InventoryItem[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as InventoryItem;
        if (data) {
          list.push({ ...data, id: docSnap.id });
        }
      });
      callback(list);
    })
    .catch((err) => {
      if (!cancelled) {
        console.warn('Inventory fetch warning:', err);
        callback([]);
      }
    });
  return () => {
    cancelled = true;
  };
}

export async function saveInventoryItemToFirestore(item: InventoryItem, npsn?: string): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Data Sarpras');
  if (isFirestoreQuotaPaused()) return false;
  const tenant = getActiveSchoolNpsn(npsn);
  const itemId = item.id || `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const ref = doc(db, SCHOOLS_COLLECTION, tenant, INVENTORY_SUBCOLLECTION, itemId);
  try {
    await setDoc(
      ref,
      {
        ...item,
        id: itemId,
        npsn: tenant,
        updatedAt: new Date().toISOString(),
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return false;
    }
    throw err;
  }
}

export async function deleteInventoryItemFromFirestore(itemId: string, npsn?: string): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Data Sarpras');
  if (isFirestoreQuotaPaused()) return false;
  const tenant = getActiveSchoolNpsn(npsn);
  const ref = doc(db, SCHOOLS_COLLECTION, tenant, INVENTORY_SUBCOLLECTION, itemId);
  try {
    await deleteDoc(ref);
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return false;
    }
    throw err;
  }
}

export async function saveInventoryBatchToFirestore(items: InventoryItem[], npsn?: string): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Data Sarpras');
  if (!items || items.length === 0) return true;
  if (isFirestoreQuotaPaused()) return false;
  const tenant = getActiveSchoolNpsn(npsn);
  const CHUNK_SIZE = 400;
  const totalChunks = Math.ceil(items.length / CHUNK_SIZE);

  try {
    for (let i = 0; i < totalChunks; i++) {
      if (isFirestoreQuotaPaused()) return false;
      const chunk = items.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((it, idx) => {
        const itemId = it.id || `inv_${Date.now()}_${i}_${idx}`;
        const ref = doc(db, SCHOOLS_COLLECTION, tenant, INVENTORY_SUBCOLLECTION, itemId);
        batch.set(
          ref,
          {
            ...it,
            id: itemId,
            npsn: tenant,
            updatedAt: new Date().toISOString(),
            serverTime: serverTimestamp(),
          },
          { merge: true }
        );
      });
      await batch.commit();
    }
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return false;
    }
    throw err;
  }
}

export function subscribeToInventoryRooms(
  npsn: string | undefined,
  callback: (rooms: string[] | null) => void
) {
  const tenant = getActiveSchoolNpsn(npsn);
  const schoolDocRef = doc(db, SCHOOLS_COLLECTION, tenant);
  let cancelled = false;
  if (isFirestoreQuotaPaused()) return () => {};
  void getDoc(schoolDocRef)
    .then((docSnap) => {
      if (cancelled) return;
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (Array.isArray(data?.inventoryRooms)) {
          const clean = data.inventoryRooms
            .map((r: any) => String(r || '').trim())
            .filter(Boolean);
          callback(clean);
          return;
        }
      }
      callback(null);
    })
    .catch(() => {
      if (!cancelled) callback(null);
    });
  return () => {
    cancelled = true;
  };
}

export async function saveInventoryRoomsToFirestore(
  rooms: string[],
  npsn?: string
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Ruang Sarpras');
  if (isFirestoreQuotaPaused()) return false;
  const tenant = getActiveSchoolNpsn(npsn);
  const cleanRooms = Array.from(
    new Set(rooms.map((r) => String(r || '').trim()).filter(Boolean))
  );
  const schoolDocRef = doc(db, SCHOOLS_COLLECTION, tenant);
  try {
    await setDoc(
      schoolDocRef,
      {
        npsn: tenant,
        inventoryRooms: cleanRooms,
        updatedAt: new Date().toISOString(),
        serverTime: serverTimestamp(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      return false;
    }
    throw err;
  }
}

