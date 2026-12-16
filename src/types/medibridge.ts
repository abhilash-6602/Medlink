export type UserRole =
  | 'patient'
  | 'doctor'
  | 'receptionist'
  | 'hospital_admin'
  | 'platform_admin';

export type SupportedLanguage = 'en' | 'te' | 'hi';

export type OrgType = 'hospital' | 'clinic';

export type VerificationStatus = 'pending' | 'verified' | 'rejected';

export type DoctorAvailabilityStatus =
  | 'available'
  | 'in_consultation'
  | 'on_break'
  | 'delayed'
  | 'offline';

export type AppointmentStatus =
  | 'booked'
  | 'checked_in'
  | 'waiting'
  | 'called'
  | 'in_consultation'
  | 'completed'
  | 'cancelled'
  | 'rescheduled'
  | 'no_show';

export type ConsultationMode = 'in_person' | 'video';

export type QueueStatus = 'active' | 'paused';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  activeDemoRole: UserRole;
  demoOrgId: string;
  demoDoctorId: string;
  preferredLanguage: SupportedLanguage;
  notificationsEnabled: boolean;
  isDemoSession?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Organization {
  id: string;
  ownerId: string;
  name: string;
  orgType: OrgType;
  city: string;
  locality: string;
  pinCode: string;
  address: string;
  phone: string;
  registrationNo: string;
  operatingHours: string;
  departments: string[];
  verificationStatus: VerificationStatus;
  isSyntheticDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Department {
  id: string;
  organizationId: string;
  name: string;
  code: string;
  description: string;
  active: boolean;
  isSyntheticDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Doctor {
  id: string;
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
  languages: string[];
  availabilityStatus: DoctorAvailabilityStatus;
  isSyntheticDemo: boolean;
  availableSlots?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DoctorSchedule {
  id: string;
  doctorId: string;
  organizationId: string;
  startTime: string;
  endTime: string;
  breakStart: string;
  breakEnd: string;
  slotDurationMinutes: number;
  slots: string[];
  isSyntheticDemo: boolean;
  updatedAt?: unknown;
}

export interface DoctorQueue {
  id: string;
  doctorId: string;
  organizationId: string;
  departmentId: string;
  date: string;
  status: QueueStatus;
  currentServingToken: string;
  nextTokenSequence: number;
  delayMinutes: number;
  breakNote: string;
  avgConsultationMinutes: number;
  activeRemainingMinutes: number;
  waitingTokens: string[];
  isSyntheticDemo: boolean;
  updatedAt?: unknown;
}

export interface TokenRecord {
  id: string;
  appointmentId: string;
  queueId: string;
  patientId: string;
  organizationId: string;
  departmentId: string;
  doctorId: string;
  date: string;
  tokenNumber: string;
  sequence: number;
  isSyntheticDemo: boolean;
  createdAt?: unknown;
}

export interface Appointment {
  id: string;
  patientId: string;
  patientLabel: string;
  organizationId: string;
  departmentId: string;
  doctorId: string;
  date: string;
  scheduledSlot: string;
  consultationMode: ConsultationMode;
  consultationFee: number;
  tokenNumber: string;
  tokenSequence: number;
  queuePosition: number;
  patientsAhead: number;
  estimatedWaitMinutes: number;
  estimatedConsultTime: string;
  recommendedArrivalWindow: string;
  checkInStatus: 'not_checked_in' | 'checked_in';
  status: AppointmentStatus;
  isWalkIn: boolean;
  isSyntheticDemo: boolean;
  actualDurationMinutes?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConsultationRecord {
  id: string;
  appointmentId: string;
  doctorId: string;
  organizationId: string;
  departmentId: string;
  durationMinutes: number;
  date: string;
  isSyntheticDemo: boolean;
  createdAt?: unknown;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'booking' | 'queue_update' | 'approaching_turn' | 'delay' | 'cancellation' | 'reschedule';
  appointmentId: string;
  read: boolean;
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt?: unknown;
}

export interface SyntheticPatientSummary {
  id: string;
  label: string;
  ageGroup: string;
  locality: string;
  preferredLanguage: SupportedLanguage;
}
