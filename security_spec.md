# MediBridge AI — Security Specification & Payload-First Rules TDD

## 1. Data Invariants

1. **Identity Integrity**: Every user-owned document (`users`, `appointments`, `medicalRecords`, `patientConsents`, `secondOpinions`, `diagnosticBookings`, `waitlists`, `notifications`) must bind `patientId` / `userId` / `uid` to `request.auth.uid` on creation (unless created as a synthetic demo/walk-in record by an authorized staff member).
2. **RBAC Escalation Lock**: A non-admin user cannot create or update their `users/{uid}` document with `role != 'patient'`. Demo workspace switching uses `activeDemoRole` which strictly gates access only to `isSyntheticDemo == true` demonstration records, never real user PII.
3. **Immutable Token & Audit Integrity**: Once an appointment is created, `tokenNumber`, `tokenSequence`, `patientId`, and `createdAt` cannot be modified. `auditLogs` are append-only (`update` and `delete` strictly denied).
4. **Terminal State Locking**: Appointments reaching `completed`, `cancelled`, or `no_show` cannot be transitioned by non-admin clients.
5. **PII Isolation**: Public queue boards (`queues/{queueId}`) never store patient names, emails, or clinical notes. Personal `users/{uid}`, `medicalRecords/{id}`, `prescriptions/{id}`, and `notifications/{id}` restrict `get` and `list` to the owner or authorized staff/admin.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must match `request.time`.
7. **Strict Schema Enforcement**: Every `create` uses `hasAll(...) && hasOnly(...)` and every `update` wraps all action branches inside `isValid[Entity](incoming())` + `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Privilege Escalation on User Profile**: `{ "uid": "attacker", "role": "platform_admin", ... }` on `/users/attacker` -> **PERMISSION_DENIED**.
2. **Shadow Ghost Field Injection**: `{ ..., "isVerified": true }` added to `/organizations/org1` -> **PERMISSION_DENIED**.
3. **Spoofed Appointment Owner**: `{ "patientId": "victim_uid", "isWalkIn": false, ... }` sent by `attacker_uid` -> **PERMISSION_DENIED**.
4. **Unverified Email Token Bypass**: Authenticated request with `email_verified: false` attempting write -> **PERMISSION_DENIED**.
5. **1MB ID Poisoning**: Document ID of 1,500 characters on `/appointments/{id}` -> **PERMISSION_DENIED**.
6. **Mutating Immutable Token Number**: Updating `tokenNumber` on an existing appointment -> **PERMISSION_DENIED**.
7. **Terminal State Re-opening**: Updating an appointment with `status == 'completed'` back to `'waiting'` as non-admin -> **PERMISSION_DENIED**.
8. **Cross-User PII Read**: Non-admin user reading `/users/victim_uid` or `/medicalRecords/victim_rec` -> **PERMISSION_DENIED**.
9. **Blanket List Query Scraping**: Querying `/medicalRecords` without `patientId == request.auth.uid` -> **PERMISSION_DENIED**.
10. **Forged Client Timestamp**: Creating `/appointments/a1` with `createdAt: "2020-01-01T00:00:00Z"` instead of server `request.time` -> **PERMISSION_DENIED**.
11. **Audit Log Tampering**: Updating or deleting an existing `/auditLogs/log1` document -> **PERMISSION_DENIED**.
12. **Type Poisoning on Whitelisted Update**: Updating `status` on `/appointments/a1` to a number `12345` or oversized string -> **PERMISSION_DENIED**.
