# Security Specification — Blackwood Asylum

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` can only be read or written by the authenticated, email-verified user whose `request.auth.uid == userId`.
2. Newly created profiles MUST start with `isPremium == false`, `credits` bounded to `0..500`, and server-verified `createdAt == request.time`.
3. `Transaction` records under `/users/{userId}/transactions/{txId}` require the parent `/users/{userId}` document to exist, cannot be updated or deleted once created, and must belong to `request.auth.uid`.
4. All string fields enforce explicit `.size()` bounds; all IDs match `^[a-zA-Z0-9_\-]+$`.
5. No PII (`email`, `phone`, `address`) is stored in `/users/{userId}` or readable by other users.

## 2. Dirty Dozen Adversarial Payloads
1. **Cross-user read**: Authenticated User B attempts `get(/users/userA)` -> `PERMISSION_DENIED`.
2. **Blanket list scraping**: Authenticated User B attempts `list(/users)` -> `PERMISSION_DENIED`.
3. **Self-assigned premium on create**: User A creates `/users/userA` with `isPremium: true` -> `PERMISSION_DENIED`.
4. **Infinite credits on create**: User A creates `/users/userA` with `credits: 9999999` -> `PERMISSION_DENIED`.
5. **Shadow field injection**: User A updates `/users/userA` with an unlisted ghost field `isAdmin: true` -> `PERMISSION_DENIED`.
6. **Arbitrary credit inflation**: User A updates `credits` from `250` to `50000` via match reward -> `PERMISSION_DENIED` (exceeds per-match cap).
7. **Immutable field tampering**: User A modifies `uid` or `createdAt` during update -> `PERMISSION_DENIED`.
8. **Spoofed timestamp**: User A sends a future `updatedAt` instead of `request.time` -> `PERMISSION_DENIED`.
9. **Oversized displayName**: User A writes a 1MB `displayName` -> `PERMISSION_DENIED`.
10. **Invalid path ID**: User A writes to `/users/userA/transactions/../../evil` or 200-char ID -> `PERMISSION_DENIED`.
11. **Unverified email**: Unverified auth token attempts write -> `PERMISSION_DENIED`.
12. **Transaction tampering**: User A attempts `update` or `delete` on `/users/userA/transactions/{txId}` -> `PERMISSION_DENIED`.
