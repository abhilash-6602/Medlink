import {
  INITIAL_SYNTHETIC_QUEUES,
  STANDARD_SLOTS,
  SYNTHETIC_APPOINTMENTS,
  SYNTHETIC_CONSULTATION_RECORDS,
  SYNTHETIC_DEPARTMENTS,
  SYNTHETIC_DOCTORS,
  SYNTHETIC_DOCTOR_SCHEDULES,
  SYNTHETIC_ORGANIZATIONS,
  TODAY_ISO,
} from '../data/syntheticDataset';
import {
  Appointment,
  AuditLog,
  ConsultationMode,
  ConsultationRecord,
  Department,
  Doctor,
  DoctorAvailabilityStatus,
  DoctorQueue,
  DoctorSchedule,
  NotificationItem,
  Organization,
  UserProfile,
  UserRole,
} from '../types/medibridge';

export const DEMO_PATIENT_CREDENTIALS = {
  email: 'demo.patient@medlink.demo',
  passcode: 'DemoPatient#2026',
  displayName: 'Suresh Babu',
  uid: 'syn_pat_01',
};

export const DEMO_DOCTOR_CREDENTIALS = {
  email: 'demo.doctor@medlink.demo',
  passcode: 'DemoDoctor#2026',
  displayName: 'Dr. Arjun Nagesh Rao',
  uid: 'demo_doc_arjun_rao',
  doctorId: 'doc_arjun_rao',
  organizationId: 'org_kims_jubilee',
};

export interface DemoSessionState {
  activeProfile: UserProfile | null;
  organizations: Organization[];
  departments: Department[];
  doctors: Doctor[];
  schedules: DoctorSchedule[];
  queues: DoctorQueue[];
  appointments: Appointment[];
  bookedSlotIds: Set<string>;
  notifications: NotificationItem[];
  consultationRecords: ConsultationRecord[];
  auditLogs: AuditLog[];
}

type Listener = () => void;

function buildInitialAppointments(): Appointment[] {
  return SYNTHETIC_APPOINTMENTS.map((appt) => {
    // Ensure Demo Patient (syn_pat_01 / Suresh Babu) owns both a completed visit
    // and an active waiting Cardiology token (KIMS-CAR-005) for synchronized demo playback.
    if (appt.id === 'syn_appt_arjun_5') {
      return {
        ...appt,
        patientId: DEMO_PATIENT_CREDENTIALS.uid,
        patientLabel: DEMO_PATIENT_CREDENTIALS.displayName,
        status: 'waiting',
        checkInStatus: 'checked_in',
        queuePosition: 1,
        patientsAhead: 0,
        estimatedWaitMinutes: 6,
        estimatedConsultTime: '+6 mins',
        recommendedArrivalWindow: 'Proceed to Cardiology waiting area',
      };
    }
    return { ...appt };
  });
}

function buildInitialBookedSlots(appts: Appointment[]): Set<string> {
  const taken = new Set<string>();
  appts.forEach((a) => {
    if (
      !a.isWalkIn &&
      !['cancelled', 'completed', 'no_show'].includes(a.status) &&
      a.scheduledSlot
    ) {
      const slotKey = `${a.doctorId}_${a.date}_${a.scheduledSlot.replace(/\s+/g, '_')}`
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 120);
      taken.add(slotKey);
    }
  });
  return taken;
}

function createFreshDemoState(profile: UserProfile | null): DemoSessionState {
  const appointments = buildInitialAppointments();
  return {
    activeProfile: profile,
    organizations: SYNTHETIC_ORGANIZATIONS.map((o) => ({ ...o })),
    departments: SYNTHETIC_DEPARTMENTS.map((d) => ({ ...d })),
    doctors: SYNTHETIC_DOCTORS.map((d) => ({ ...d })),
    schedules: SYNTHETIC_DOCTOR_SCHEDULES.map((s) => ({ ...s })),
    queues: INITIAL_SYNTHETIC_QUEUES.map((q) => ({ ...q, waitingTokens: [...q.waitingTokens] })),
    appointments,
    bookedSlotIds: buildInitialBookedSlots(appointments),
    notifications: [
      {
        id: 'demo_notif_1',
        userId: DEMO_PATIENT_CREDENTIALS.uid,
        title: 'Token KIMS-CAR-005 Next in Queue',
        message: 'Dr. Arjun Nagesh Rao is currently serving KIMS-CAR-004. Estimated wait is ~6 mins.',
        type: 'approaching_turn',
        appointmentId: 'syn_appt_arjun_5',
        read: false,
      },
    ],
    consultationRecords: SYNTHETIC_CONSULTATION_RECORDS.map((c) => ({ ...c })),
    auditLogs: [
      {
        id: 'demo_log_init',
        actorId: DEMO_DOCTOR_CREDENTIALS.uid,
        actorRole: 'doctor',
        action: 'DEMO_QUEUE_READY',
        targetType: 'queue',
        targetId: `doc_arjun_rao_${TODAY_ISO}`,
        details: 'Initialized Cardiology demonstration queue (Serving KIMS-CAR-004; Next KIMS-CAR-005).',
      },
    ],
  };
}

let state: DemoSessionState = createFreshDemoState(null);
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((fn) => fn());
}

export function subscribeDemoStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDemoState(): DemoSessionState {
  return state;
}

export function isDemoSessionActive(): boolean {
  return Boolean(state.activeProfile?.isDemoSession);
}

export function signInDemoSession(kind: 'patient' | 'doctor'): UserProfile {
  const profile: UserProfile =
    kind === 'doctor'
      ? {
          uid: DEMO_DOCTOR_CREDENTIALS.uid,
          email: DEMO_DOCTOR_CREDENTIALS.email,
          displayName: DEMO_DOCTOR_CREDENTIALS.displayName,
          role: 'doctor',
          activeDemoRole: 'doctor',
          demoOrgId: DEMO_DOCTOR_CREDENTIALS.organizationId,
          demoDoctorId: DEMO_DOCTOR_CREDENTIALS.doctorId,
          preferredLanguage: 'en',
          notificationsEnabled: true,
          isDemoSession: true,
        }
      : {
          uid: DEMO_PATIENT_CREDENTIALS.uid,
          email: DEMO_PATIENT_CREDENTIALS.email,
          displayName: DEMO_PATIENT_CREDENTIALS.displayName,
          role: 'patient',
          activeDemoRole: 'patient',
          demoOrgId: DEMO_DOCTOR_CREDENTIALS.organizationId,
          demoDoctorId: DEMO_DOCTOR_CREDENTIALS.doctorId,
          preferredLanguage: 'en',
          notificationsEnabled: true,
          isDemoSession: true,
        };

  state = createFreshDemoState(profile);
  emit();
  return profile;
}

export function signOutDemoSession(): void {
  state = createFreshDemoState(null);
  emit();
}

function formatClockTime(waitMinutes: number): string {
  const target = new Date(Date.now() + Math.max(0, waitMinutes) * 60_000);
  return target.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function sanitizeKey(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export function demoUpdateUserPreferences(
  updates: Partial<
    Pick<
      UserProfile,
      'displayName' | 'activeDemoRole' | 'demoOrgId' | 'demoDoctorId' | 'preferredLanguage' | 'notificationsEnabled'
    >
  >
): void {
  if (!state.activeProfile) return;
  state = {
    ...state,
    activeProfile: {
      ...state.activeProfile,
      ...updates,
    },
  };
  emit();
}

export function demoBookAppointment(params: {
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
}): Appointment {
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

  const slotKey = sanitizeKey(`${doctor.id}_${date}_${scheduledSlot.replace(/\s+/g, '_')}`);
  if (!isWalkIn && state.bookedSlotIds.has(slotKey)) {
    throw new Error('This time slot has already been booked. Please select another available slot.');
  }

  const queueId = sanitizeKey(`${doctor.id}_${date}`);
  const existingQueue = state.queues.find((q) => q.id === queueId) || {
    id: queueId,
    doctorId: doctor.id,
    organizationId: organization.id,
    departmentId: doctor.departmentId,
    date,
    status: 'active' as const,
    currentServingToken: '',
    nextTokenSequence: 1,
    delayMinutes: 0,
    breakNote: '',
    avgConsultationMinutes: doctor.avgConsultationMinutes,
    activeRemainingMinutes: 0,
    waitingTokens: [],
    isSyntheticDemo: true,
  };

  const seq = existingQueue.nextTokenSequence;
  const orgCode = organization.name.replace(/[^A-Z]/gi, '').slice(0, 4).toUpperCase();
  const deptCode = doctor.departmentId.slice(0, 3).toUpperCase();
  const tokenNumber = `${orgCode}-${deptCode}-${String(seq).padStart(3, '0')}`;
  const appointmentId = sanitizeKey(
    `demo_appt_${doctor.id.slice(0, 8)}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`
  );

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
  const estimatedConsultTime = formatClockTime(estimatedWaitMinutes);
  const recommendedArrivalWindow =
    isWalkIn || estimatedWaitMinutes <= 15
      ? 'Please stay near reception'
      : `Arrive ~${Math.max(10, estimatedWaitMinutes - 15)} mins before turn`;

  const created: Appointment = {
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
    isSyntheticDemo: true,
  };

  const nextQueue: DoctorQueue = {
    ...existingQueue,
    nextTokenSequence: seq + 1,
    waitingTokens: updatedWaiting,
  };
  const nextQueues = state.queues.some((q) => q.id === queueId)
    ? state.queues.map((q) => (q.id === queueId ? nextQueue : q))
    : [...state.queues, nextQueue];

  const nextSlots = new Set(state.bookedSlotIds);
  if (!isWalkIn) nextSlots.add(slotKey);

  const nextNotif: NotificationItem = {
    id: `demo_notif_${Date.now()}`,
    userId: patientId,
    title: `Token ${tokenNumber} Confirmed`,
    message: `Appointment at ${organization.name} on ${date} (${scheduledSlot}). Est. wait: ~${estimatedWaitMinutes} mins.`,
    type: 'booking',
    appointmentId,
    read: false,
  };

  const nextAudit =
    actorRole !== 'patient' && actorId
      ? [
          {
            id: `demo_log_${Date.now()}`,
            actorId,
            actorRole,
            action: isWalkIn ? 'WALK_IN_REGISTERED' : 'STAFF_BOOKED_APPOINTMENT',
            targetType: 'appointment',
            targetId: appointmentId,
            details: `Registered ${isWalkIn ? 'walk-in' : 'scheduled'} token ${tokenNumber} for ${doctor.name}.`,
          },
          ...state.auditLogs,
        ]
      : state.auditLogs;

  state = {
    ...state,
    queues: nextQueues,
    appointments: [created, ...state.appointments],
    bookedSlotIds: nextSlots,
    notifications: [nextNotif, ...state.notifications],
    auditLogs: nextAudit,
  };
  emit();
  return created;
}

export function demoCancelAppointment(
  appointment: Appointment,
  actorId: string,
  actorRole: string
): void {
  const slotKey = sanitizeKey(
    `${appointment.doctorId}_${appointment.date}_${appointment.scheduledSlot.replace(/\s+/g, '_')}`
  );
  const nextSlots = new Set(state.bookedSlotIds);
  nextSlots.delete(slotKey);

  const queueId = sanitizeKey(`${appointment.doctorId}_${appointment.date}`);
  const nextQueues = state.queues.map((q) => {
    if (q.id !== queueId) return q;
    return {
      ...q,
      waitingTokens: q.waitingTokens.filter((t) => t !== appointment.tokenNumber),
      currentServingToken:
        q.currentServingToken === appointment.tokenNumber ? '' : q.currentServingToken,
      activeRemainingMinutes:
        q.currentServingToken === appointment.tokenNumber ? 0 : q.activeRemainingMinutes,
    };
  });

  const nextAppointments = state.appointments.map((a) =>
    a.id === appointment.id
      ? {
          ...a,
          status: 'cancelled' as const,
          queuePosition: 0,
          patientsAhead: 0,
          estimatedWaitMinutes: 0,
          estimatedConsultTime: 'Cancelled',
          recommendedArrivalWindow: 'Appointment cancelled',
        }
      : a
  );

  const nextNotif: NotificationItem = {
    id: `demo_notif_cancel_${Date.now()}`,
    userId: appointment.patientId,
    title: `Token ${appointment.tokenNumber} Cancelled`,
    message: `Your appointment for ${appointment.date} (${appointment.scheduledSlot}) was cancelled and the slot was released.`,
    type: 'cancellation',
    appointmentId: appointment.id,
    read: false,
  };

  const nextAudit =
    actorRole !== 'patient'
      ? [
          {
            id: `demo_log_cancel_${Date.now()}`,
            actorId,
            actorRole,
            action: 'CANCEL_APPOINTMENT',
            targetType: 'appointment',
            targetId: appointment.id,
            details: `Cancelled token ${appointment.tokenNumber}; slot released.`,
          },
          ...state.auditLogs,
        ]
      : state.auditLogs;

  state = {
    ...state,
    queues: nextQueues,
    appointments: nextAppointments,
    bookedSlotIds: nextSlots,
    notifications: [nextNotif, ...state.notifications],
    auditLogs: nextAudit,
  };
  emit();
}

export function demoRescheduleAppointment(
  appointment: Appointment,
  newSlot: string,
  actorId: string,
  actorRole: string
): void {
  const oldKey = sanitizeKey(
    `${appointment.doctorId}_${appointment.date}_${appointment.scheduledSlot.replace(/\s+/g, '_')}`
  );
  const newKey = sanitizeKey(
    `${appointment.doctorId}_${appointment.date}_${newSlot.replace(/\s+/g, '_')}`
  );
  if (state.bookedSlotIds.has(newKey)) {
    throw new Error('Selected replacement slot is already claimed. Please pick another time.');
  }
  const nextSlots = new Set(state.bookedSlotIds);
  nextSlots.delete(oldKey);
  nextSlots.add(newKey);

  const nextAppointments = state.appointments.map((a) =>
    a.id === appointment.id
      ? { ...a, scheduledSlot: newSlot, status: 'rescheduled' as const }
      : a
  );

  const nextNotif: NotificationItem = {
    id: `demo_notif_resched_${Date.now()}`,
    userId: appointment.patientId,
    title: `Token ${appointment.tokenNumber} Rescheduled`,
    message: `Updated appointment slot to ${newSlot} on ${appointment.date}. Your token remains ${appointment.tokenNumber}.`,
    type: 'reschedule',
    appointmentId: appointment.id,
    read: false,
  };

  const nextAudit =
    actorRole !== 'patient'
      ? [
          {
            id: `demo_log_resched_${Date.now()}`,
            actorId,
            actorRole,
            action: 'RESCHEDULE_APPOINTMENT',
            targetType: 'appointment',
            targetId: appointment.id,
            details: `Rescheduled token ${appointment.tokenNumber} from ${appointment.scheduledSlot} to ${newSlot}.`,
          },
          ...state.auditLogs,
        ]
      : state.auditLogs;

  state = {
    ...state,
    appointments: nextAppointments,
    bookedSlotIds: nextSlots,
    notifications: [nextNotif, ...state.notifications],
    auditLogs: nextAudit,
  };
  emit();
}

export function demoStaffQueueAction(params: {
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
}): void {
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

  let nextWaitingTokens = [...queue.waitingTokens];
  let nextServing = queue.currentServingToken;
  let nextStatus = queue.status;
  let nextDelay = queue.delayMinutes;
  let nextBreakNote = queue.breakNote;
  let nextRemaining = queue.activeRemainingMinutes;
  let auditDetail = '';

  const updatedApptsMap = new Map<string, Appointment>();
  state.appointments.forEach((a) => updatedApptsMap.set(a.id, a));
  const extraCons: ConsultationRecord[] = [];
  const extraNotifs: NotificationItem[] = [];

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
    updatedApptsMap.set(targetAppointment.id, {
      ...targetAppointment,
      checkInStatus: 'checked_in',
      status: 'waiting',
    });
    if (!nextWaitingTokens.includes(targetAppointment.tokenNumber)) {
      nextWaitingTokens.push(targetAppointment.tokenNumber);
    }
    auditDetail = `Checked in patient token ${targetAppointment.tokenNumber}.`;
  } else if (action === 'call_next') {
    if (activeAppt && activeAppt.status === 'in_consultation') {
      updatedApptsMap.set(activeAppt.id, {
        ...activeAppt,
        status: 'completed',
        queuePosition: 0,
        patientsAhead: 0,
        estimatedWaitMinutes: 0,
        estimatedConsultTime: 'Completed',
      });
      extraCons.push({
        id: `demo_cons_${activeAppt.id}_${Date.now()}`,
        appointmentId: activeAppt.id,
        doctorId: queue.doctorId,
        organizationId: queue.organizationId,
        departmentId: queue.departmentId,
        durationMinutes: queue.avgConsultationMinutes,
        date: queue.date,
        isSyntheticDemo: true,
      });
    }
    const nextToken = nextWaitingTokens.shift() || '';
    nextServing = nextToken;
    nextRemaining = nextToken ? queue.avgConsultationMinutes : 0;
    const nextAppt = appointments.find((a) => a.tokenNumber === nextToken && a.date === queue.date);
    if (nextAppt) {
      updatedApptsMap.set(nextAppt.id, {
        ...nextAppt,
        status: 'called',
        checkInStatus: 'checked_in',
        queuePosition: 1,
        patientsAhead: 0,
        estimatedWaitMinutes: 0,
        estimatedConsultTime: 'Ready now',
        recommendedArrivalWindow: 'Proceed to consultation room',
      });
      extraNotifs.push({
        id: `demo_notif_call_${Date.now()}`,
        userId: nextAppt.patientId,
        title: `Token ${nextToken} Called`,
        message: 'Your token has been called. Please proceed to the consultation room.',
        type: 'approaching_turn',
        appointmentId: nextAppt.id,
        read: false,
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
    updatedApptsMap.set(targetAppointment.id, {
      ...targetAppointment,
      status: 'in_consultation',
      checkInStatus: 'checked_in',
      queuePosition: 0,
      patientsAhead: 0,
      estimatedWaitMinutes: 0,
      estimatedConsultTime: 'In Consultation',
    });
    auditDetail = `Started consultation for token ${targetAppointment.tokenNumber}.`;
  } else if (action === 'complete_consultation' && targetAppointment) {
    if (targetAppointment.status !== 'in_consultation' && targetAppointment.status !== 'called') {
      throw new Error('Only active or called consultations can be marked completed.');
    }
    updatedApptsMap.set(targetAppointment.id, {
      ...targetAppointment,
      status: 'completed',
      queuePosition: 0,
      patientsAhead: 0,
      estimatedWaitMinutes: 0,
      estimatedConsultTime: 'Completed',
    });
    extraCons.push({
      id: `demo_cons_${targetAppointment.id}_${Date.now()}`,
      appointmentId: targetAppointment.id,
      doctorId: queue.doctorId,
      organizationId: queue.organizationId,
      departmentId: queue.departmentId,
      durationMinutes: queue.avgConsultationMinutes,
      date: queue.date,
      isSyntheticDemo: true,
    });
    if (nextServing === targetAppointment.tokenNumber) {
      nextServing = '';
      nextRemaining = 0;
    }
    auditDetail = `Completed consultation for token ${targetAppointment.tokenNumber}.`;
  } else if (action === 'mark_no_show' && targetAppointment) {
    nextWaitingTokens = nextWaitingTokens.filter((t) => t !== targetAppointment.tokenNumber);
    updatedApptsMap.set(targetAppointment.id, {
      ...targetAppointment,
      status: 'no_show',
      queuePosition: 0,
      patientsAhead: 0,
      estimatedWaitMinutes: 0,
      estimatedConsultTime: 'No-show',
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

  nextWaitingTokens.forEach((token, idx) => {
    const existing = Array.from(updatedApptsMap.values()).find(
      (a) => a.tokenNumber === token && a.date === queue.date
    );
    if (
      existing &&
      !['completed', 'cancelled', 'no_show', 'in_consultation', 'called'].includes(existing.status)
    ) {
      const estWait =
        (nextServing ? nextRemaining : 0) + idx * queue.avgConsultationMinutes + nextDelay;
      updatedApptsMap.set(existing.id, {
        ...existing,
        queuePosition: idx + 1,
        patientsAhead: idx,
        estimatedWaitMinutes: estWait,
        estimatedConsultTime: formatClockTime(estWait),
        recommendedArrivalWindow:
          estWait <= 15
            ? 'Proceed to waiting area'
            : `Arrive ~${Math.max(10, estWait - 15)} mins before turn`,
      });
    }
  });

  const nextQueue: DoctorQueue = {
    ...queue,
    status: nextStatus,
    currentServingToken: nextServing,
    waitingTokens: nextWaitingTokens,
    delayMinutes: nextDelay,
    breakNote: nextBreakNote,
    activeRemainingMinutes: nextRemaining,
  };

  const nextQueues = state.queues.some((q) => q.id === queue.id)
    ? state.queues.map((q) => (q.id === queue.id ? nextQueue : q))
    : [...state.queues, nextQueue];

  state = {
    ...state,
    queues: nextQueues,
    appointments: Array.from(updatedApptsMap.values()),
    consultationRecords: [...extraCons, ...state.consultationRecords],
    notifications: [...extraNotifs, ...state.notifications],
    auditLogs: [
      {
        id: `demo_log_${action}_${Date.now()}`,
        actorId,
        actorRole,
        action: action.toUpperCase(),
        targetType: 'queue',
        targetId: queue.id,
        details: auditDetail,
      },
      ...state.auditLogs,
    ],
  };
  emit();
}

export function demoUpdateDoctorAvailability(
  doctorId: string,
  availabilityStatus: DoctorAvailabilityStatus,
  actorId: string,
  actorRole: string
): void {
  state = {
    ...state,
    doctors: state.doctors.map((d) =>
      d.id === doctorId ? { ...d, availabilityStatus } : d
    ),
    auditLogs: [
      {
        id: `demo_log_avail_${Date.now()}`,
        actorId,
        actorRole,
        action: 'UPDATE_DOCTOR_AVAILABILITY',
        targetType: 'doctor',
        targetId: doctorId,
        details: `Updated availability status to ${availabilityStatus}.`,
      },
      ...state.auditLogs,
    ],
  };
  emit();
}

export function demoSaveDepartment(params: {
  organizationId: string;
  name: string;
  code: string;
  description: string;
  actorId: string;
  actorRole: string;
}): Department {
  const dept: Department = {
    id: sanitizeKey(`${params.organizationId}_${params.code.toLowerCase()}_${Date.now().toString(36)}`),
    organizationId: params.organizationId,
    name: params.name.trim(),
    code: params.code.trim().toUpperCase().slice(0, 8),
    description: params.description.trim(),
    active: true,
    isSyntheticDemo: true,
  };
  state = {
    ...state,
    organizations: state.organizations.map((o) =>
      o.id === params.organizationId && !o.departments.includes(dept.id)
        ? { ...o, departments: [...o.departments, dept.id] }
        : o
    ),
    departments: [...state.departments, dept],
    auditLogs: [
      {
        id: `demo_log_dept_${Date.now()}`,
        actorId: params.actorId,
        actorRole: params.actorRole,
        action: 'ADD_DEPARTMENT',
        targetType: 'department',
        targetId: dept.id,
        details: `Configured department ${dept.name} (${dept.code}).`,
      },
      ...state.auditLogs,
    ],
  };
  emit();
  return dept;
}

export function demoSaveDoctor(params: {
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
}): Doctor {
  const doctorId = sanitizeKey(`demo_doc_${Date.now()}`);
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
    availableSlots: STANDARD_SLOTS,
  };
  const schedule: DoctorSchedule = {
    id: sanitizeKey(`sched_${doctorId}`),
    doctorId,
    organizationId: params.organizationId,
    startTime: '09:00 AM',
    endTime: '05:30 PM',
    breakStart: '01:00 PM',
    breakEnd: '02:00 PM',
    slotDurationMinutes: 30,
    slots: STANDARD_SLOTS,
    isSyntheticDemo: true,
  };
  state = {
    ...state,
    doctors: [...state.doctors, doctor],
    schedules: [...state.schedules, schedule],
    auditLogs: [
      {
        id: `demo_log_doc_${Date.now()}`,
        actorId: params.ownerId,
        actorRole: params.actorRole,
        action: 'ADD_DOCTOR',
        targetType: 'doctor',
        targetId: doctorId,
        details: `Added ${doctor.name} (${doctor.specialization}).`,
      },
      ...state.auditLogs,
    ],
  };
  emit();
  return doctor;
}

export function demoUpdateDoctorSchedule(params: {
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
}): void {
  const { doctor } = params;
  const schedId = sanitizeKey(`sched_${doctor.id}`);
  const nextSched: DoctorSchedule = {
    id: schedId,
    doctorId: doctor.id,
    organizationId: doctor.organizationId,
    startTime: params.startTime,
    endTime: params.endTime,
    breakStart: params.breakStart,
    breakEnd: params.breakEnd,
    slotDurationMinutes: 30,
    slots: STANDARD_SLOTS,
    isSyntheticDemo: doctor.isSyntheticDemo,
  };
  state = {
    ...state,
    doctors: state.doctors.map((d) =>
      d.id === doctor.id
        ? {
            ...d,
            avgConsultationMinutes: params.avgConsultationMinutes,
            consultationFee: params.consultationFee,
            availabilityStatus: params.availabilityStatus,
          }
        : d
    ),
    schedules: state.schedules.some((s) => s.id === schedId)
      ? state.schedules.map((s) => (s.id === schedId ? nextSched : s))
      : [...state.schedules, nextSched],
    auditLogs: [
      {
        id: `demo_log_sched_${Date.now()}`,
        actorId: params.actorId,
        actorRole: params.actorRole,
        action: 'UPDATE_DOCTOR_SCHEDULE',
        targetType: 'doctor',
        targetId: doctor.id,
        details: `Updated ${doctor.name} schedule (${params.startTime}-${params.endTime}).`,
      },
      ...state.auditLogs,
    ],
  };
  emit();
}

export function demoUpdateOrgSettings(params: {
  organization: Organization;
  operatingHours: string;
  phone: string;
}): void {
  state = {
    ...state,
    organizations: state.organizations.map((o) =>
      o.id === params.organization.id
        ? {
            ...o,
            operatingHours: params.operatingHours.trim(),
            phone: params.phone.trim(),
          }
        : o
    ),
  };
  emit();
}

export function demoMarkNotificationRead(notificationId: string): void {
  state = {
    ...state,
    notifications: state.notifications.map((n) =>
      n.id === notificationId ? { ...n, read: true } : n
    ),
  };
  emit();
}
