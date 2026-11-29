export * from "./connections";
export * from "./uploads";
export * from "./users";
export * from "./quota";
export * from "./notifications";
export * from "./pools";

import { connections, bucketMetrics, activity } from "./connections";
import { uploadSessions, uploadParts } from "./uploads";
import { users, teams, teamMembers, teamMemberAccess, loginAttempts, s3Keys } from "./users";
import {
  quotaState,
  quotaInventory,
  quotaReservations,
  quotaDaily,
} from "./quota";
import {
  administrativeAudit,
  notificationRecipients,
  notifications,
  webhookOutbox,
} from "./notifications";
import {
  bucketPolicyLocks,
  storagePools,
  storagePoolMembers,
  storagePoolKeys,
  storagePoolObjects,
  storagePoolScans,
  storagePoolCandidates,
} from "./pools";

export const postgresSchema = {
  connections,
  bucketMetrics,
  activity,
  uploadSessions,
  uploadParts,
  users,
  teams,
  teamMembers,
  teamMemberAccess,
  loginAttempts,
  s3Keys,
  quotaState,
  quotaInventory,
  quotaReservations,
  quotaDaily,
  administrativeAudit,
  notificationRecipients,
  notifications,
  webhookOutbox,
  bucketPolicyLocks,
  storagePools,
  storagePoolMembers,
  storagePoolKeys,
  storagePoolObjects,
  storagePoolScans,
  storagePoolCandidates,
};
