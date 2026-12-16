import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  User,
} from 'firebase/auth';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import {
  INITIAL_SYNTHETIC_QUEUES,
  STANDARD_SLOTS,
  SYNTHETIC_APPOINTMENTS,
  SYNTHETIC_DEPARTMENTS,
  SYNTHETIC_DOCTORS,
  SYNTHETIC_ORGANIZATIONS,
  TODAY_ISO,
} from '../data/syntheticDataset';
import {
  Appointment,
  AppointmentStatus,
  ConsultationMode,
  Department,
  Doctor,
  DoctorAvailabilityStatus,
  DoctorQueue,
  Organization,
  UserProfile,
  UserRole,
} from '../types/medibridge';
import {
  demoBookAppointment,
  demoCancelAppointment,
  demoMarkNotificationRead,
  demoRescheduleAppointment,
  demoSaveDepartment,
  demoSaveDoctor,
  demoStaffQueueAction,
  demoUpdateDoctorAvailability,
  demoUpdateDoctorSchedule,
  demoUpdateOrgSettings,
  demoUpdateUserPreferences,
  isDemoSessionActive,
} from './demoStore';

export const WAITING_TIME_DISCLAIMER =
  'Waiting times are estimates and may change depending on consultation duration and doctor availability.';

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export function buildQueueId(doctorId: string, date: string): string {
  return sanitizeId(`${doctorId}_${date}`);
}

export function buildSlotId(doctorId: string, date: string, timeSlot: string): string {
  return sanitizeId(`${doctorId}_${date}_${timeSlot.replace(/\s+/g, '_')}`);
}

export function formatEstimatedClockTime(waitMinutes: number): string {
  const target = new Date(Date.now() + Math.max(0, waitMinutes) * 60_000);
  return target.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function computeLiveQueueMetrics(
  appointment: Appointment,
  queue: DoctorQueue | undefined
): {
  queuePosition: number;
  patientsAhead: number;
  estimatedWaitMinutes: number;
  estimatedRangeText: string;
  estimatedConsultTime: string;
  recommendedArrivalWindow: string;
  isPaused: boolean;
  delayMinutes: number;
  currentServingToken: string;
} {
  if (!queue) {
    return {
      queuePosition: appointment.queuePosition,
      patientsAhead: appointment.patientsAhead,
      estimatedWaitMinutes: appointment.estimatedWaitMinutes,
      estimatedRangeText: `${Math.max(0, appointment.estimatedWaitMinutes - 4)}–${
        appointment.estimatedWaitMinutes + 6
      } mins`,
      estimatedConsultTime: appointment.estimatedConsultTime,
      recommendedArrivalWindow: appointment.recommendedArrivalWindow,
      isPaused: false,
      delayMinutes: 0,
      currentServingToken: '—',
    };
  }

  if (['completed', 'cancelled', 'no_show'].includes(appointment.status)) {
    return {
      queuePosition: 0,
      patientsAhead: 0,
      estimatedWaitMinutes: 0,
      estimatedRangeText: '0 mins',
      estimatedConsultTime: appointment.status === 'completed' ? 'Completed' : appointment.status,
      recommendedArrivalWindow: 'Session closed',
      isPaused: queue.status === 'paused',
      delayMinutes: queue.delayMinutes,
      currentServingToken: queue.currentServingToken || '—',
    };
  }

  if (appointment.status === 'in_consultation' || appointment.tokenNumber === queue.currentServingToken) {
    return {
      queuePosition: 0,
      patientsAhead: 0,
      estimatedWaitMinutes: 0,
      estimatedRangeText: 'In Consultation',
      estimatedConsultTime: 'Now',
      recommendedArrivalWindow: 'Currently with doctor',
      isPaused: queue.status === 'paused',
      delayMinutes: queue.delayMinutes,
      currentServingToken: queue.currentServingToken || appointment.tokenNumber,
    };
  }

  if (appointment.status === 'called') {
    return {
      queuePosition: 1,
      patientsAhead: 0,
      estimatedWaitMinutes: 0,
      estimatedRangeText: 'Called Now',
      estimatedConsultTime: 'Ready now',
      recommendedArrivalWindow: 'Proceed to consultation room',
      isPaused: queue.status === 'paused',
      delayMinutes: queue.delayMinutes,
      currentServingToken: queue.currentServingToken || '—',
    };
  }

  const idx = queue.waitingTokens.indexOf(appointment.tokenNumber);
  const eligibleAhead = idx >= 0 ? idx : Math.max(0, appointment.patientsAhead);
  const queuePosition = eligibleAhead + 1;

  // Deterministic formula:
  // Remaining active consultation + (eligibleAhead * avgConsultationMinutes) + delayMinutes
  const remainingCurrent = queue.currentServingToken ? Math.max(0, queue.activeRemainingMinutes) : 0;
  const estWait =
    remainingCurrent + eligibleAhead * queue.avgConsultationMinutes + Math.max(0, queue.delayMinutes);

  const minWait = Math.max(0, estWait - Math.min(8, Math.round(queue.avgConsultationMinutes * 0.25)));
  const maxWait = estWait + Math.max(5, Math.round(queue.avgConsultationMinutes * 0.35));

  const arrivalText =
    queue.status === 'paused'
      ? `Queue paused (${queue.breakNote || 'scheduled break'})`
      : estWait <= 15
      ? 'Proceed to waiting area now'
      : `Arrive ~${Math.max(10, estWait - 15)} mins before turn`;

  return {
    queuePosition,
    patientsAhead: eligibleAhead,
    estimatedWaitMinutes: estWait,
    estimatedRangeText: `${minWait}–${maxWait} mins`,
    estimatedConsultTime: formatEstimatedClockTime(estWait),
    recommendedArrivalWindow: arrivalText,
    isPaused: queue.status === 'paused',
    delayMinutes: queue.delayMinutes,
    currentServingToken: queue.currentServingToken || '—',
  };
}

// -----------------------------------------------------------------------------
// Centralized Firebase Authentication Helpers
// -----------------------------------------------------------------------------
export async function signInWithGoogleAccount(requestedPortalRole?: UserRole): Promise<UserProfile> {
  const cred = await signInWithPopup(auth, googleProvider);
  return ensureUserProfile(cred.user, requestedPortalRole);
}

export async function signInWithEmailAccount(
  email: string,
  password: string,
  requestedPortalRole?: UserRole
): Promise<UserProfile> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  if (!cred.user.emailVerified) {
    await sendEmailVerification(cred.user).catch(() => undefined);
    throw new Error('Please verify your email address using the link sent to your inbox, or use Google Sign-In.');
  }
  return ensureUserProfile(cred.user, requestedPortalRole);
}

export async function registerPatientEmailAccount(
  fullName: string,
  email: string,
  password: string
): Promise<void> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(cred.user, { displayName: fullName.trim() });
  await sendEmailVerification(cred.user);
}

export async function sendAccountPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function ensureUserProfile(user: User, preferredRole?: UserRole): Promise<UserProfile> {
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      if (preferredRole && preferredRole !== existing.activeDemoRole) {
        await updateDoc(ref, {
          activeDemoRole: preferredRole,
          updatedAt: serverTimestamp(),
        });
        return { ...existing, activeDemoRole: preferredRole };
      }
      return existing;
    }

    const initialDemoRole: UserRole = preferredRole || 'patient';
    const profile: UserProfile = {
      uid: user.uid,
      email: user.email || `${user.uid}@medlink.demo`,
      displayName: user.displayName || 'MedLink User',
      role: 'patient', // Public registration always assigns base role 'patient'
      activeDemoRole: initialDemoRole,
      demoOrgId: 'org_kims_jubilee',
      demoDoctorId: 'doc_arjun_rao',
      preferredLanguage: 'en',
      notificationsEnabled: true,
    };
    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function updateUserWorkspacePreferences(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      'displayName' | 'activeDemoRole' | 'demoOrgId' | 'demoDoctorId' | 'preferredLanguage' | 'notificationsEnabled'
    >
  >
): Promise<void> {
  if (isDemoSessionActive()) {
    demoUpdateUserPreferences(updates);
    return;
  }
  const ref = doc(db, 'users', uid);
  try {
    await updateDoc(ref, {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

// -----------------------------------------------------------------------------
// Live Queue Demo Sync (Guarded, Compact Batch)
// -----------------------------------------------------------------------------
export async function seedLiveDemoQueuesToFirestore(uid: string): Promise<number> {
  if (isDemoSessionActive()) {
    return 0;
  }
  const batch = writeBatch(db);
  let count = 0;
  try {
    for (const q of INITIAL_SYNTHETIC_QUEUES) {
      const qRef = doc(db, 'queues', q.id);
      const existing = await getDoc(qRef);
      if (!existing.exists()) {
        batch.set(qRef, {
          ...q,
          updatedAt: serverTimestamp(),
        });
        count++;
      }
    }

    const activeSamples = SYNTHETIC_APPOINTMENTS.filter(
      (a) =>
        (a.doctorId === 'doc_arjun_rao' || a.doctorId === 'doc_venkat_chary') &&
        ['in_consultation', 'called', 'waiting', 'checked_in', 'booked'].includes(a.status)
    ).slice(0, 6);

    for (const appt of activeSamples) {
      const aRef = doc(db, 'appointments', appt.id);
      const existing = await getDoc(aRef);
      if (!existing.exists()) {
        batch.set(aRef, {
          id: appt.id,
          patientId: appt.patientId,
          patientLabel: appt.patientLabel,
          organizationId: appt.organizationId,
          departmentId: appt.departmentId,
          doctorId: appt.doctorId,
          date: appt.date,
          scheduledSlot: appt.scheduledSlot,
          consultationMode: appt.consultationMode,
          consultationFee: appt.consultationFee,
          tokenNumber: appt.tokenNumber,
          tokenSequence: appt.tokenSequence,
          queuePosition: appt.queuePosition,
          patientsAhead: appt.patientsAhead,
          estimatedWaitMinutes: appt.estimatedWaitMinutes,
          estimatedConsultTime: appt.estimatedConsultTime,
          recommendedArrivalWindow: appt.recommendedArrivalWindow,
          checkInStatus: appt.checkInStatus,
          status: appt.status,
          isWalkIn: appt.isWalkIn,
          isSyntheticDemo: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count++;
      }
    }

    if (count > 0) {
      const logId = `log_seed_${Date.now()}`;
      batch.set(doc(db, 'auditLogs', logId), {
        id: logId,
        actorId: uid,
        actorRole: 'demo_staff',
        action: 'SYNC_LIVE_DEMO_QUEUES',
        targetType: 'queues',
        targetId: 'initial_queues',
        details: `Synchronized ${count} live queue and active appointment records to Cloud Firestore.`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    }
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'queues/seed');
  }
}

// -----------------------------------------------------------------------------
// Atomic Appointment & Token Booking (Scheduled + Walk-In)
// -----------------------------------------------------------------------------
export async function bookAppointmentAtomic(params: {
  patientId: string;
  patientLabel: string;
  doctor: Doctor;
  organization: Organization;
  date: string;
  scheduledSlot: string;
  consultationMode: ConsultationMode;
  isWalkIn?: boolean;
  actorId?: string;
  actorRole?: UserRole;
}): Promise<Appointment> {
  if (isDemoSessionActive()) {
    return demoBookAppointment(params);
  }
  const {
    patientId,
    patientLabel,
    doctor,
    organization,
    date,
    scheduledSlot,
    consultationMode,
    isWalkIn = false,
    actorId,
    actorRole = 'patient',
  } = params;

  const queueId = buildQueueId(doctor.id, date);
  const slotId = buildSlotId(doctor.id, date, scheduledSlot);
  const appointmentId = sanitizeId(
    `appt_${doctor.id.slice(0, 10)}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  );
  const notifId = sanitizeId(`notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);

  const queueRef = doc(db, 'queues', queueId);
  const slotRef = doc(db, 'appointmentSlots', slotId);
  const apptRef = doc(db, 'appointments', appointmentId);
  const notifRef = doc(db, 'notifications', notifId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const [slotSnap, queueSnap] = await Promise.all([tx.get(slotRef), tx.get(queueRef)]);

      if (!isWalkIn && slotSnap.exists() && slotSnap.data().isBooked === true) {
        throw new Error('This time slot has already been booked. Please select another available slot.');
      }

      const fallbackQueue = INITIAL_SYNTHETIC_QUEUES.find((q) => q.id === queueId);
      const existingQueue: DoctorQueue = queueSnap.exists()
        ? (queueSnap.data() as DoctorQueue)
        : fallbackQueue || {
            id: queueId,
            doctorId: doctor.id,
            organizationId: organization.id,
            departmentId: doctor.departmentId,
            date,
            status: 'active',
            currentServingToken: '',
            nextTokenSequence: 1,
            delayMinutes: 0,
            breakNote: '',
            avgConsultationMinutes: doctor.avgConsultationMinutes,
            activeRemainingMinutes: 0,
            waitingTokens: [],
            isSyntheticDemo: organization.isSyntheticDemo,
          };

      const seq = existingQueue.nextTokenSequence;
      const orgCode = organization.name
        .replace(/[^A-Z]/gi, '')
        .slice(0, 4)
        .toUpperCase();
      const deptCode = doctor.departmentId.slice(0, 3).toUpperCase();
      const tokenNumber = `${orgCode}-${deptCode}-${String(seq).padStart(3, '0')}`;
      const tokenId = sanitizeId(`${queueId}_${seq}`);

      const updatedWaiting = [...existingQueue.waitingTokens, tokenNumber];
      const patientsAhead = existingQueue.waitingTokens.length;
      const queuePosition = patientsAhead + 1;
      const remainingCurrent = existingQueue.currentServingToken
        ? Math.max(0, existingQueue.activeRemainingMinutes)
        : 0;
      const estimatedWaitMinutes =
        remainingCurrent +
        patientsAhead * existingQueue.avgConsultationMinutes +
        Math.max(0, existingQueue.delayMinutes);
      const estimatedConsultTime = formatEstimatedClockTime(estimatedWaitMinutes);
      const recommendedArrivalWindow =
        isWalkIn || estimatedWaitMinutes <= 15
          ? 'Please stay near reception'
          : `Arrive ~${Math.max(10, estimatedWaitMinutes - 15)} mins before turn`;

      const newAppointment: Appointment = {
        id: appointmentId,
        patientId,
        patientLabel: patientLabel.slice(0, 75),
        organizationId: organization.id,
        departmentId: doctor.departmentId,
        doctorId: doctor.id,
        date,
        scheduledSlot,
        consultationMode,
        consultationFee: doctor.consultationFee,
        tokenNumber,
        tokenSequence: seq,
        queuePosition,
        patientsAhead,
        estimatedWaitMinutes,
        estimatedConsultTime,
        recommendedArrivalWindow,
        checkInStatus: isWalkIn ? 'checked_in' : 'not_checked_in',
        status: isWalkIn ? 'waiting' : 'booked',
        isWalkIn,
        isSyntheticDemo: organization.isSyntheticDemo,
      };

      if (!queueSnap.exists()) {
        tx.set(queueRef, {
          ...existingQueue,
          nextTokenSequence: seq + 1,
          waitingTokens: updatedWaiting,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(queueRef, {
          nextTokenSequence: seq + 1,
          waitingTokens: updatedWaiting,
          updatedAt: serverTimestamp(),
        });
      }

      // Create immutable token record scoped to queue
      tx.set(doc(db, 'tokens', tokenId), {
        id: tokenId,
        appointmentId,
        queueId,
        patientId,
        organizationId: organization.id,
        departmentId: doctor.departmentId,
        doctorId: doctor.id,
        date,
        tokenNumber,
        sequence: seq,
        isSyntheticDemo: organization.isSyntheticDemo,
        createdAt: serverTimestamp(),
      });

      if (!isWalkIn) {
        if (!slotSnap.exists()) {
          tx.set(slotRef, {
            id: slotId,
            doctorId: doctor.id,
            organizationId: organization.id,
            date,
            timeSlot: scheduledSlot,
            isBooked: true,
            appointmentId,
            patientId,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(slotRef, {
            isBooked: true,
            appointmentId,
            patientId,
            updatedAt: serverTimestamp(),
          });
        }
      }

      tx.set(apptRef, {
        ...newAppointment,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(notifRef, {
        id: notifId,
        userId: patientId,
        title: `Token ${tokenNumber} Confirmed`,
        message: `Appointment at ${organization.name} on ${date} (${scheduledSlot}). Est. wait: ~${estimatedWaitMinutes} mins.`,
        type: 'booking',
        appointmentId,
        read: false,
        createdAt: serverTimestamp(),
      });

      if (actorRole !== 'patient' && actorId) {
        const logId = sanitizeId(`log_reg_${Date.now()}`);
        tx.set(doc(db, 'auditLogs', logId), {
          id: logId,
          actorId,
          actorRole,
          action: isWalkIn ? 'WALK_IN_REGISTERED' : 'STAFF_BOOKED_APPOINTMENT',
          targetType: 'appointment',
          targetId: appointmentId,
          details: `Registered ${isWalkIn ? 'walk-in' : 'scheduled'} token ${tokenNumber} for ${doctor.name}.`,
          createdAt: serverTimestamp(),
        });
      }

      return newAppointment;
    });

    return result;
  } catch (error) {
    if (error instanceof Error && error.message.includes('already been booked')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `appointments/${appointmentId}`);
  }
}

export async function cancelAppointmentAtomic(
  appointment: Appointment,
  actorId: string,
  actorRole: string
): Promise<void> {
  if (isDemoSessionActive()) {
    demoCancelAppointment(appointment, actorId, actorRole);
    return;
  }
  const queueId = buildQueueId(appointment.doctorId, appointment.date);
  const slotId = buildSlotId(appointment.doctorId, appointment.date, appointment.scheduledSlot);
  const apptRef = doc(db, 'appointments', appointment.id);
  const queueRef = doc(db, 'queues', queueId);
  const slotRef = doc(db, 'appointmentSlots', slotId);

  try {
    await runTransaction(db, async (tx) => {
      const [apptSnap, queueSnap, slotSnap] = await Promise.all([
        tx.get(apptRef),
        tx.get(queueRef),
        tx.get(slotRef),
      ]);

      if (!apptSnap.exists()) {
        throw new Error('Appointment record not found in Cloud Firestore.');
      }

      tx.update(apptRef, {
        status: 'cancelled',
        queuePosition: 0,
        patientsAhead: 0,
        estimatedWaitMinutes: 0,
        estimatedConsultTime: 'Cancelled',
        recommendedArrivalWindow: 'Appointment cancelled',
        updatedAt: serverTimestamp(),
      });

      if (slotSnap.exists() && slotSnap.data().appointmentId === appointment.id) {
        tx.update(slotRef, {
          isBooked: false,
          appointmentId: '',
          patientId: '',
          updatedAt: serverTimestamp(),
        });
      }

      if (queueSnap.exists()) {
        const qData = queueSnap.data() as DoctorQueue;
        const filteredTokens = qData.waitingTokens.filter((t) => t !== appointment.tokenNumber);
        const updates: Record<string, unknown> = {
          waitingTokens: filteredTokens,
          updatedAt: serverTimestamp(),
        };
        if (qData.currentServingToken === appointment.tokenNumber) {
          updates.currentServingToken = '';
          updates.activeRemainingMinutes = 0;
        }
        tx.update(queueRef, updates);
      }

      const notifId = sanitizeId(`notif_cancel_${Date.now()}`);
      tx.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: appointment.patientId,
        title: `Token ${appointment.tokenNumber} Cancelled`,
        message: `Your appointment for ${appointment.date} (${appointment.scheduledSlot}) was cancelled and the slot was released.`,
        type: 'cancellation',
        appointmentId: appointment.id,
        read: false,
        createdAt: serverTimestamp(),
      });

      if (actorRole !== 'patient') {
        const logId = sanitizeId(`log_cancel_${Date.now()}`);
        tx.set(doc(db, 'auditLogs', logId), {
          id: logId,
          actorId,
          actorRole,
          action: 'CANCEL_APPOINTMENT',
          targetType: 'appointment',
          targetId: appointment.id,
          details: `Cancelled token ${appointment.tokenNumber}; original token retired and queue recalculated.`,
          createdAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${appointment.id}`);
  }
}

export async function rescheduleAppointmentAtomic(
  appointment: Appointment,
  newSlot: string,
  actorId: string,
  actorRole: string = 'patient'
): Promise<void> {
  if (isDemoSessionActive()) {
    demoRescheduleAppointment(appointment, newSlot, actorId, actorRole);
    return;
  }
  const oldSlotId = buildSlotId(appointment.doctorId, appointment.date, appointment.scheduledSlot);
  const newSlotId = buildSlotId(appointment.doctorId, appointment.date, newSlot);
  const apptRef = doc(db, 'appointments', appointment.id);
  const oldSlotRef = doc(db, 'appointmentSlots', oldSlotId);
  const newSlotRef = doc(db, 'appointmentSlots', newSlotId);

  try {
    await runTransaction(db, async (tx) => {
      const [oldSnap, newSnap] = await Promise.all([tx.get(oldSlotRef), tx.get(newSlotRef)]);
      if (newSnap.exists() && newSnap.data().isBooked === true) {
        throw new Error('Selected replacement slot is already claimed. Please pick another time.');
      }

      if (oldSnap.exists() && oldSnap.data().appointmentId === appointment.id) {
        tx.update(oldSlotRef, {
          isBooked: false,
          appointmentId: '',
          patientId: '',
          updatedAt: serverTimestamp(),
        });
      }

      if (!newSnap.exists()) {
        tx.set(newSlotRef, {
          id: newSlotId,
          doctorId: appointment.doctorId,
          organizationId: appointment.organizationId,
          date: appointment.date,
          timeSlot: newSlot,
          isBooked: true,
          appointmentId: appointment.id,
          patientId: appointment.patientId,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(newSlotRef, {
          isBooked: true,
          appointmentId: appointment.id,
          patientId: appointment.patientId,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(apptRef, {
        scheduledSlot: newSlot,
        status: 'rescheduled',
        updatedAt: serverTimestamp(),
      });

      const notifId = sanitizeId(`notif_resched_${Date.now()}`);
      tx.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: appointment.patientId,
        title: `Token ${appointment.tokenNumber} Rescheduled`,
        message: `Updated appointment slot to ${newSlot} on ${appointment.date}. Your token number remains ${appointment.tokenNumber}.`,
        type: 'reschedule',
        appointmentId: appointment.id,
        read: false,
        createdAt: serverTimestamp(),
      });

      if (actorRole !== 'patient') {
        const logId = sanitizeId(`log_resched_${Date.now()}`);
        tx.set(doc(db, 'auditLogs', logId), {
          id: logId,
          actorId,
          actorRole,
          action: 'RESCHEDULE_APPOINTMENT',
          targetType: 'appointment',
          targetId: appointment.id,
          details: `Rescheduled token ${appointment.tokenNumber} from ${appointment.scheduledSlot} to ${newSlot}.`,
          createdAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('already claimed')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${appointment.id}`);
  }
}

export async function performStaffQueueAction(params: {
  action:
    | 'check_in'
    | 'call_next'
    | 'start_consultation'
    | 'complete_consultation'
    | 'mark_no_show'
    | 'pause_queue'
    | 'resume_queue'
    | 'set_delay';
  queue: DoctorQueue;
  appointments: Appointment[];
  targetAppointment?: Appointment;
  delayMinutes?: number;
  breakNote?: string;
  actorId: string;
  actorRole: string;
}): Promise<void> {
  if (isDemoSessionActive()) {
    demoStaffQueueAction(params);
    return;
  }
  const {
    action,
    queue,
    appointments,
    targetAppointment,
    delayMinutes = 0,
    breakNote = '',
    actorId,
    actorRole,
  } = params;

  const queueRef = doc(db, 'queues', queue.id);
  const batch = writeBatch(db);
  const logId = sanitizeId(`log_${action}_${Date.now()}`);

  try {
    let nextWaitingTokens = [...queue.waitingTokens];
    let nextServing = queue.currentServingToken;
    let nextStatus = queue.status;
    let nextDelay = queue.delayMinutes;
    let nextBreakNote = queue.breakNote;
    let nextRemaining = queue.activeRemainingMinutes;
    let auditDetail = '';

    const activeAppt = appointments.find(
      (a) =>
        a.doctorId === queue.doctorId &&
        a.date === queue.date &&
        (a.status === 'in_consultation' || a.tokenNumber === queue.currentServingToken)
    );

    if (action === 'check_in' && targetAppointment) {
      if (targetAppointment.status !== 'booked' && targetAppointment.status !== 'rescheduled') {
        throw new Error('Only booked or rescheduled appointments can be checked in.');
      }
      batch.update(doc(db, 'appointments', targetAppointment.id), {
        checkInStatus: 'checked_in',
        status: 'waiting',
        updatedAt: serverTimestamp(),
      });
      if (!nextWaitingTokens.includes(targetAppointment.tokenNumber)) {
        nextWaitingTokens.push(targetAppointment.tokenNumber);
      }
      auditDetail = `Checked in patient token ${targetAppointment.tokenNumber}.`;
    } else if (action === 'call_next') {
      if (activeAppt && activeAppt.status === 'in_consultation') {
        batch.update(doc(db, 'appointments', activeAppt.id), {
          status: 'completed',
          queuePosition: 0,
          patientsAhead: 0,
          estimatedWaitMinutes: 0,
          estimatedConsultTime: 'Completed',
          updatedAt: serverTimestamp(),
        });
        const consId = sanitizeId(`cons_${activeAppt.id}_${Date.now()}`);
        batch.set(doc(db, 'consultationRecords', consId), {
          id: consId,
          appointmentId: activeAppt.id,
          doctorId: queue.doctorId,
          organizationId: queue.organizationId,
          departmentId: queue.departmentId,
          durationMinutes: queue.avgConsultationMinutes,
          date: queue.date,
          isSyntheticDemo: true,
          createdAt: serverTimestamp(),
        });
      }
      const nextToken = nextWaitingTokens.shift() || '';
      nextServing = nextToken;
      nextRemaining = nextToken ? queue.avgConsultationMinutes : 0;
      const nextAppt = appointments.find((a) => a.tokenNumber === nextToken && a.date === queue.date);
      if (nextAppt) {
        batch.update(doc(db, 'appointments', nextAppt.id), {
          status: 'called',
          checkInStatus: 'checked_in',
          queuePosition: 1,
          patientsAhead: 0,
          estimatedWaitMinutes: 0,
          estimatedConsultTime: 'Ready now',
          recommendedArrivalWindow: 'Proceed to consultation room',
          updatedAt: serverTimestamp(),
        });
        const notifId = sanitizeId(`notif_next_${Date.now()}`);
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: nextAppt.patientId,
          title: `Token ${nextToken} Called`,
          message: `Your token has been called. Please proceed to the consultation room.`,
          type: 'approaching_turn',
          appointmentId: nextAppt.id,
          read: false,
          createdAt: serverTimestamp(),
        });
      }
      auditDetail = nextToken ? `Called next token ${nextToken}.` : 'Queue cleared; no waiting tokens.';
    } else if (action === 'start_consultation' && targetAppointment) {
      if (['completed', 'cancelled', 'no_show'].includes(targetAppointment.status)) {
        throw new Error('Cannot start consultation on a closed appointment.');
      }
      nextServing = targetAppointment.tokenNumber;
      nextWaitingTokens = nextWaitingTokens.filter((t) => t !== targetAppointment.tokenNumber);
      nextRemaining = queue.avgConsultationMinutes;
      batch.update(doc(db, 'appointments', targetAppointment.id), {
        status: 'in_consultation',
        checkInStatus: 'checked_in',
        queuePosition: 0,
        patientsAhead: 0,
        estimatedWaitMinutes: 0,
        estimatedConsultTime: 'In Consultation',
        updatedAt: serverTimestamp(),
      });
      auditDetail = `Started consultation for token ${targetAppointment.tokenNumber}.`;
    } else if (action === 'complete_consultation' && targetAppointment) {
      if (targetAppointment.status !== 'in_consultation' && targetAppointment.status !== 'called') {
        throw new Error('Only active or called consultations can be marked completed.');
      }
      batch.update(doc(db, 'appointments', targetAppointment.id), {
        status: 'completed',
        queuePosition: 0,
        patientsAhead: 0,
        estimatedWaitMinutes: 0,
        estimatedConsultTime: 'Completed',
        updatedAt: serverTimestamp(),
      });
      const consId = sanitizeId(`cons_${targetAppointment.id}_${Date.now()}`);
      batch.set(doc(db, 'consultationRecords', consId), {
        id: consId,
        appointmentId: targetAppointment.id,
        doctorId: queue.doctorId,
        organizationId: queue.organizationId,
        departmentId: queue.departmentId,
        durationMinutes: queue.avgConsultationMinutes,
        date: queue.date,
        isSyntheticDemo: true,
        createdAt: serverTimestamp(),
      });
      if (nextServing === targetAppointment.tokenNumber) {
        nextServing = '';
        nextRemaining = 0;
      }
      auditDetail = `Completed consultation for token ${targetAppointment.tokenNumber}.`;
    } else if (action === 'mark_no_show' && targetAppointment) {
      nextWaitingTokens = nextWaitingTokens.filter((t) => t !== targetAppointment.tokenNumber);
      batch.update(doc(db, 'appointments', targetAppointment.id), {
        status: 'no_show',
        queuePosition: 0,
        patientsAhead: 0,
        estimatedWaitMinutes: 0,
        estimatedConsultTime: 'No-show',
        updatedAt: serverTimestamp(),
      });
      if (nextServing === targetAppointment.tokenNumber) {
        nextServing = '';
        nextRemaining = 0;
      }
      auditDetail = `Marked token ${targetAppointment.tokenNumber} as no-show.`;
    } else if (action === 'pause_queue') {
      nextStatus = 'paused';
      nextBreakNote = breakNote || 'Scheduled doctor break';
      auditDetail = `Paused queue: ${nextBreakNote}`;
    } else if (action === 'resume_queue') {
      nextStatus = 'active';
      nextBreakNote = '';
      auditDetail = 'Resumed queue.';
    } else if (action === 'set_delay') {
      nextDelay = Math.max(0, Math.min(240, delayMinutes));
      nextBreakNote = breakNote || (nextDelay > 0 ? `Doctor delayed by ${nextDelay} mins` : '');
      auditDetail = `Updated queue delay to ${nextDelay} mins.`;
    }

    batch.update(queueRef, {
      status: nextStatus,
      currentServingToken: nextServing,
      waitingTokens: nextWaitingTokens,
      delayMinutes: nextDelay,
      breakNote: nextBreakNote,
      activeRemainingMinutes: nextRemaining,
      updatedAt: serverTimestamp(),
    });

    // Recalculate active waiting appointments belonging to this queue
    nextWaitingTokens.forEach((token, idx) => {
      const appt = appointments.find((a) => a.tokenNumber === token && a.date === queue.date);
      if (
        appt &&
        !['completed', 'cancelled', 'no_show', 'in_consultation', 'called'].includes(appt.status)
      ) {
        const estWait =
          (nextServing ? nextRemaining : 0) +
          idx * queue.avgConsultationMinutes +
          nextDelay;
        batch.update(doc(db, 'appointments', appt.id), {
          queuePosition: idx + 1,
          patientsAhead: idx,
          estimatedWaitMinutes: estWait,
          estimatedConsultTime: formatEstimatedClockTime(estWait),
          recommendedArrivalWindow:
            estWait <= 15 ? 'Proceed to waiting area' : `Arrive ~${Math.max(10, estWait - 15)} mins before turn`,
          updatedAt: serverTimestamp(),
        });
      }
    });

    batch.set(doc(db, 'auditLogs', logId), {
      id: logId,
      actorId,
      actorRole,
      action: action.toUpperCase(),
      targetType: 'queue',
      targetId: queue.id,
      details: auditDetail.slice(0, 290),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `queues/${queue.id}`);
  }
}

export async function updateDoctorAvailability(
  doctorId: string,
  availabilityStatus: DoctorAvailabilityStatus,
  actorId: string,
  actorRole: string
): Promise<void> {
  if (isDemoSessionActive()) {
    demoUpdateDoctorAvailability(doctorId, availabilityStatus, actorId, actorRole);
    return;
  }
  try {
    const docRef = doc(db, 'doctors', doctorId);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      await updateDoc(docRef, {
        availabilityStatus,
        updatedAt: serverTimestamp(),
      });
    }
    const logId = sanitizeId(`log_doc_avail_${Date.now()}`);
    await setDoc(doc(db, 'auditLogs', logId), {
      id: logId,
      actorId,
      actorRole,
      action: 'UPDATE_DOCTOR_AVAILABILITY',
      targetType: 'doctor',
      targetId: doctorId,
      details: `Updated availability status to ${availabilityStatus}.`,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `doctors/${doctorId}`);
  }
}

// -----------------------------------------------------------------------------
// Doctors, Departments & Organization Settings Management
// -----------------------------------------------------------------------------
export async function saveDepartmentConfig(params: {
  organizationId: string;
  name: string;
  code: string;
  description: string;
  actorId: string;
  actorRole: string;
}): Promise<Department> {
  if (isDemoSessionActive()) {
    return demoSaveDepartment(params);
  }
  const deptId = sanitizeId(`${params.organizationId}_${params.code.toLowerCase()}_${Date.now().toString(36)}`);
  const dept: Department = {
    id: deptId,
    organizationId: params.organizationId,
    name: params.name.trim(),
    code: params.code.trim().toUpperCase().slice(0, 8),
    description: params.description.trim(),
    active: true,
    isSyntheticDemo: true,
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'departments', deptId), {
      ...dept,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const logId = sanitizeId(`log_dept_${Date.now()}`);
    batch.set(doc(db, 'auditLogs', logId), {
      id: logId,
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: 'ADD_DEPARTMENT',
      targetType: 'department',
      targetId: deptId,
      details: `Configured department ${dept.name} (${dept.code}).`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return dept;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `departments/${deptId}`);
  }
}

export async function saveDoctorConfig(params: {
  ownerId: string;
  organizationId: string;
  departmentId: string;
  name: string;
  qualifications: string;
  registrationNo: string;
  specialization: string;
  consultationFee: number;
  avgConsultationMinutes: number;
  experienceYears: number;
  actorRole: string;
}): Promise<Doctor> {
  if (isDemoSessionActive()) {
    return demoSaveDoctor(params);
  }
  const doctorId = sanitizeId(`doc_${Date.now()}`);
  const scheduleId = sanitizeId(`sched_${doctorId}`);
  const doctor: Doctor = {
    id: doctorId,
    ownerId: params.ownerId,
    organizationId: params.organizationId,
    departmentId: params.departmentId,
    name: params.name.trim(),
    qualifications: params.qualifications.trim(),
    registrationNo: params.registrationNo.trim(),
    specialization: params.specialization.trim(),
    consultationFee: Number(params.consultationFee) || 500,
    avgConsultationMinutes: Math.max(5, Math.min(90, Number(params.avgConsultationMinutes) || 12)),
    experienceYears: Math.max(0, Number(params.experienceYears) || 5),
    languages: ['English', 'Telugu', 'Hindi'],
    availabilityStatus: 'available',
    isSyntheticDemo: true,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'doctors', doctorId), {
      ...doctor,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'doctorSchedules', scheduleId), {
      id: scheduleId,
      doctorId,
      organizationId: params.organizationId,
      startTime: '09:00 AM',
      endTime: '05:30 PM',
      breakStart: '01:00 PM',
      breakEnd: '02:00 PM',
      slotDurationMinutes: 30,
      slots: STANDARD_SLOTS,
      isSyntheticDemo: true,
      updatedAt: serverTimestamp(),
    });
    const logId = sanitizeId(`log_doc_${Date.now()}`);
    batch.set(doc(db, 'auditLogs', logId), {
      id: logId,
      actorId: params.ownerId,
      actorRole: params.actorRole,
      action: 'ADD_DOCTOR',
      targetType: 'doctor',
      targetId: doctorId,
      details: `Added ${doctor.name} (${doctor.specialization}) with ${doctor.avgConsultationMinutes}m avg consult.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return doctor;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `doctors/${doctorId}`);
  }
}

export async function updateDoctorScheduleAndDuration(params: {
  doctor: Doctor;
  avgConsultationMinutes: number;
  consultationFee: number;
  availabilityStatus: DoctorAvailabilityStatus;
  startTime: string;
  endTime: string;
  breakStart: string;
  breakEnd: string;
  actorId: string;
  actorRole: string;
}): Promise<void> {
  if (isDemoSessionActive()) {
    demoUpdateDoctorSchedule(params);
    return;
  }
  const { doctor } = params;
  const docRef = doc(db, 'doctors', doctor.id);
  const schedRef = doc(db, 'doctorSchedules', sanitizeId(`sched_${doctor.id}`));
  try {
    const batch = writeBatch(db);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      batch.update(docRef, {
        avgConsultationMinutes: params.avgConsultationMinutes,
        consultationFee: params.consultationFee,
        availabilityStatus: params.availabilityStatus,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(docRef, {
        id: doctor.id,
        ownerId: params.actorId,
        organizationId: doctor.organizationId,
        departmentId: doctor.departmentId,
        name: doctor.name,
        qualifications: doctor.qualifications,
        registrationNo: doctor.registrationNo,
        specialization: doctor.specialization,
        consultationFee: params.consultationFee,
        avgConsultationMinutes: params.avgConsultationMinutes,
        experienceYears: doctor.experienceYears,
        languages: doctor.languages,
        availabilityStatus: params.availabilityStatus,
        isSyntheticDemo: doctor.isSyntheticDemo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(schedRef, {
      id: sanitizeId(`sched_${doctor.id}`),
      doctorId: doctor.id,
      organizationId: doctor.organizationId,
      startTime: params.startTime,
      endTime: params.endTime,
      breakStart: params.breakStart,
      breakEnd: params.breakEnd,
      slotDurationMinutes: 30,
      slots: STANDARD_SLOTS,
      isSyntheticDemo: doctor.isSyntheticDemo,
      updatedAt: serverTimestamp(),
    });

    const logId = sanitizeId(`log_sched_${Date.now()}`);
    batch.set(doc(db, 'auditLogs', logId), {
      id: logId,
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: 'UPDATE_DOCTOR_SCHEDULE',
      targetType: 'doctor',
      targetId: doctor.id,
      details: `Updated ${doctor.name} schedule (${params.startTime}-${params.endTime}) & ${params.avgConsultationMinutes}m consult duration.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `doctorSchedules/${doctor.id}`);
  }
}

export async function updateOrganizationSettings(params: {
  organization: Organization;
  operatingHours: string;
  phone: string;
  actorId: string;
  actorRole: string;
}): Promise<void> {
  if (isDemoSessionActive()) {
    demoUpdateOrgSettings(params);
    return;
  }
  const orgRef = doc(db, 'organizations', params.organization.id);
  try {
    const snap = await getDoc(orgRef);
    if (snap.exists()) {
      await updateDoc(orgRef, {
        operatingHours: params.operatingHours.trim(),
        phone: params.phone.trim(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(orgRef, {
        id: params.organization.id,
        ownerId: params.actorId,
        name: params.organization.name,
        orgType: params.organization.orgType,
        city: params.organization.city,
        locality: params.organization.locality,
        pinCode: params.organization.pinCode,
        address: params.organization.address,
        phone: params.phone.trim(),
        registrationNo: params.organization.registrationNo,
        operatingHours: params.operatingHours.trim(),
        departments: params.organization.departments,
        verificationStatus: params.organization.verificationStatus,
        isSyntheticDemo: params.organization.isSyntheticDemo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `organizations/${params.organization.id}`);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  if (isDemoSessionActive()) {
    demoMarkNotificationRead(notificationId);
    return;
  }
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export function getDoctorById(doctorId: string, customDoctors: Doctor[] = []): Doctor | undefined {
  return [...customDoctors, ...SYNTHETIC_DOCTORS].find((d) => d.id === doctorId);
}

export function getOrgById(orgId: string, customOrgs: Organization[] = []): Organization | undefined {
  return [...customOrgs, ...SYNTHETIC_ORGANIZATIONS].find((o) => o.id === orgId);
}

export function getDepartmentName(deptId: string, customDepts: Department[] = []): string {
  const found = [...customDepts, ...SYNTHETIC_DEPARTMENTS].find((d) => d.id === deptId);
  if (found) return found.name;
  return deptId
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function getDefaultTodayDate(): string {
  return TODAY_ISO;
}
