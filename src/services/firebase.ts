import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { PREMIUM_BONUS_CREDITS, PREMIUM_PRICE_USD, type ShopItem } from '../shared/gameData';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface PlayerProfile {
  uid: string;
  displayName: string;
  credits: number;
  isPremium: boolean;
  equippedFlashlight: string;
  equippedOutfit: string;
  ownedItems: string[];
  matchesPlayed: number;
  escapes: number;
  isGuest?: boolean;
}

const LOCAL_PROFILE_KEY = 'blackwood_asylum_guest_profile_v1';

export function loadLocalGuestProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(LOCAL_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
      if (parsed && typeof parsed.credits === 'number' && Array.isArray(parsed.ownedItems)) {
        return {
          uid: 'guest',
          displayName: parsed.displayName || 'Ward Survivor',
          credits: parsed.credits,
          isPremium: Boolean(parsed.isPremium),
          equippedFlashlight: parsed.equippedFlashlight || 'halogen_standard',
          equippedOutfit: parsed.equippedOutfit || 'orderly_gray',
          ownedItems: parsed.ownedItems,
          matchesPlayed: parsed.matchesPlayed || 0,
          escapes: parsed.escapes || 0,
          isGuest: true,
        };
      }
    }
  } catch {
    // ignore storage failures
  }
  return {
    uid: 'guest',
    displayName: 'Ward Survivor',
    credits: 250,
    isPremium: false,
    equippedFlashlight: 'halogen_standard',
    equippedOutfit: 'orderly_gray',
    ownedItems: ['halogen_standard', 'orderly_gray'],
    matchesPlayed: 0,
    escapes: 0,
    isGuest: true,
  };
}

export function saveLocalGuestProfile(profile: PlayerProfile) {
  try {
    localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage failures
  }
}

export function subscribeAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

export async function loadOrCreateUserProfile(user: User): Promise<PlayerProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const d = snap.data();
      return {
        uid: user.uid,
        displayName: String(d.displayName || user.displayName || 'Survivor').slice(0, 32),
        credits: Number(d.credits ?? 250),
        isPremium: Boolean(d.isPremium),
        equippedFlashlight: String(d.equippedFlashlight || 'halogen_standard'),
        equippedOutfit: String(d.equippedOutfit || 'orderly_gray'),
        ownedItems: Array.isArray(d.ownedItems) ? d.ownedItems.map(String) : ['halogen_standard', 'orderly_gray'],
        matchesPlayed: Number(d.matchesPlayed ?? 0),
        escapes: Number(d.escapes ?? 0),
        isGuest: false,
      };
    }

    const cleanName = (user.displayName || 'Ward Survivor').replace(/[^\w\s-]/g, '').trim().slice(0, 28) || 'Ward Survivor';
    const initialDoc = {
      uid: user.uid,
      displayName: cleanName,
      credits: 250,
      isPremium: false,
      equippedFlashlight: 'halogen_standard',
      equippedOutfit: 'orderly_gray',
      ownedItems: ['halogen_standard', 'orderly_gray'],
      matchesPlayed: 0,
      escapes: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, initialDoc);
    return {
      uid: user.uid,
      displayName: cleanName,
      credits: 250,
      isPremium: false,
      equippedFlashlight: 'halogen_standard',
      equippedOutfit: 'orderly_gray',
      ownedItems: ['halogen_standard', 'orderly_gray'],
      matchesPlayed: 0,
      escapes: 0,
      isGuest: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function equipProfileItem(
  profile: PlayerProfile,
  category: ShopItem['category'],
  itemId: string,
): Promise<PlayerProfile> {
  const next: PlayerProfile = {
    ...profile,
    equippedFlashlight: category === 'flashlight' ? itemId : profile.equippedFlashlight,
    equippedOutfit: category === 'outfit' ? itemId : profile.equippedOutfit,
  };
  if (profile.isGuest) {
    saveLocalGuestProfile(next);
    return next;
  }

  const path = `users/${profile.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', profile.uid), {
      displayName: next.displayName,
      equippedFlashlight: next.equippedFlashlight,
      equippedOutfit: next.equippedOutfit,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return next;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function purchaseShopItem(profile: PlayerProfile, item: ShopItem): Promise<PlayerProfile> {
  if (profile.ownedItems.includes(item.id)) {
    return equipProfileItem(profile, item.category, item.id);
  }
  const cost = profile.isPremium && item.premiumIncluded ? 0 : item.priceCredits;
  if (profile.credits < cost) {
    throw new Error('Insufficient Dread Credits.');
  }

  const nextOwned = Array.from(new Set([...profile.ownedItems, item.id])).slice(0, 32);
  const next: PlayerProfile = {
    ...profile,
    credits: profile.credits - cost,
    ownedItems: nextOwned,
    equippedFlashlight: item.category === 'flashlight' ? item.id : profile.equippedFlashlight,
    equippedOutfit: item.category === 'outfit' ? item.id : profile.equippedOutfit,
  };

  if (profile.isGuest) {
    saveLocalGuestProfile(next);
    return next;
  }

  const path = `users/${profile.uid}`;
  const txId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', profile.uid), {
      credits: next.credits,
      ownedItems: next.ownedItems,
      equippedFlashlight: next.equippedFlashlight,
      equippedOutfit: next.equippedOutfit,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', profile.uid, 'transactions', txId), {
      uid: profile.uid,
      type: 'shop_purchase',
      itemId: item.id,
      amount: -cost,
      currency: 'CR',
      amountUsd: 0,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return next;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordMatchOutcome(
  profile: PlayerProfile,
  earnedCredits: number,
  escaped: boolean,
): Promise<PlayerProfile> {
  const capped = Math.max(0, Math.min(1200, Math.round(earnedCredits)));
  const next: PlayerProfile = {
    ...profile,
    credits: profile.credits + capped,
    matchesPlayed: profile.matchesPlayed + 1,
    escapes: profile.escapes + (escaped ? 1 : 0),
  };

  if (profile.isGuest) {
    saveLocalGuestProfile(next);
    return next;
  }

  const path = `users/${profile.uid}`;
  const txId = `rw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', profile.uid), {
      credits: next.credits,
      matchesPlayed: next.matchesPlayed,
      escapes: next.escapes,
      updatedAt: serverTimestamp(),
    });
    if (capped > 0) {
      batch.set(doc(db, 'users', profile.uid, 'transactions', txId), {
        uid: profile.uid,
        type: 'reward',
        itemId: escaped ? 'asylum_escape' : 'survival_run',
        amount: capped,
        currency: 'CR',
        amountUsd: 0,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return next;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upgradeAccountToPremium(
  profile: PlayerProfile,
  receiptId: string,
): Promise<PlayerProfile> {
  if (profile.isPremium) return profile;

  const nextOwned = Array.from(
    new Set([...profile.ownedItems, 'solaris_gold', 'gilded_phantom', 'walkie_radio']),
  ).slice(0, 32);

  const next: PlayerProfile = {
    ...profile,
    isPremium: true,
    credits: profile.credits + PREMIUM_BONUS_CREDITS,
    ownedItems: nextOwned,
    equippedFlashlight: 'solaris_gold',
    equippedOutfit: 'gilded_phantom',
  };

  if (profile.isGuest) {
    saveLocalGuestProfile(next);
    return next;
  }

  const path = `users/${profile.uid}`;
  const txId = `pm_${receiptId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', profile.uid), {
      isPremium: true,
      premiumPurchasedAt: serverTimestamp(),
      credits: next.credits,
      ownedItems: next.ownedItems,
      equippedFlashlight: next.equippedFlashlight,
      equippedOutfit: next.equippedOutfit,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', profile.uid, 'transactions', txId), {
      uid: profile.uid,
      type: 'premium_upgrade',
      itemId: 'wardens_pass_usd_399',
      amount: PREMIUM_BONUS_CREDITS,
      currency: 'USD',
      amountUsd: PREMIUM_PRICE_USD,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return next;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
