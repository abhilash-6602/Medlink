/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, testFirestoreConnection } from './lib/firebase';
import { ensureUserProfile } from './lib/queueEngine';
import {
  DemoSessionState,
  getDemoState,
  signOutDemoSession,
  subscribeDemoStore,
} from './lib/demoStore';
import {
  INITIAL_SYNTHETIC_QUEUES,
  SYNTHETIC_APPOINTMENTS,
  SYNTHETIC_CONSULTATION_RECORDS,
  SYNTHETIC_DEPARTMENTS,
  SYNTHETIC_DOCTORS,
  SYNTHETIC_DOCTOR_SCHEDULES,
  SYNTHETIC_ORGANIZATIONS,
} from './data/syntheticDataset';
import {
  Appointment,
  AuditLog,
  ConsultationRecord,
  Department,
  Doctor,
  DoctorQueue,
  DoctorSchedule,
  NotificationItem,
  Organization,
  UserProfile,
} from './types/medibridge';
import { AuthEntryIntent, PublicLandingPage } from './components/PublicLandingPage';
import { AuthModal } from './components/AuthModal';
import { PatientPortal } from './components/PatientPortal';
import { StaffPortal } from './components/StaffPortal';
import { PublicQueueDisplay } from './components/PublicQueueDisplay';
import { AssistantDrawer } from './components/AssistantDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';

function mergeById<T extends { id: string }>(liveItems: T[], fallbackItems: T[]): T[] {
  const map = new Map<string, T>();
  fallbackItems.forEach((item) => map.set(item.id, item));
  liveItems.forEach((item) => map.set(item.id, item));
  return Array.from(map.values());
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseProfile, setFirebaseProfile] = useState<UserProfile | null>(null);
  const [demoState, setDemoState] = useState<DemoSessionState>(() => getDemoState());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authIntent, setAuthIntent] = useState<AuthEntryIntent>('patient_login');
  const [showPublicDisplay, setShowPublicDisplay] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);

  // Live Firestore Collections merged cleanly with Synthetic Dataset
  const [liveOrgs, setLiveOrgs] = useState<Organization[]>([]);
  const [liveDepts, setLiveDepts] = useState<Department[]>([]);
  const [liveDoctors, setLiveDoctors] = useState<Doctor[]>([]);
  const [liveSchedules, setLiveSchedules] = useState<DoctorSchedule[]>([]);
  const [liveQueues, setLiveQueues] = useState<DoctorQueue[]>([]);
  const [ownedAppointments, setOwnedAppointments] = useState<Appointment[]>([]);
  const [demoAppointments, setDemoAppointments] = useState<Appointment[]>([]);
  const [bookedSlotIds, setBookedSlotIds] = useState<Set<string>>(new Set());
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [liveConsultRecords, setLiveConsultRecords] = useState<ConsultationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    const unsubDemo = subscribeDemoStore(() => {
      setDemoState(getDemoState());
    });
    return unsubDemo;
  }, []);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser || !fbUser.emailVerified) {
        setFirebaseProfile(null);
        setAuthReady(true);
        return;
      }
      try {
        const loaded = await ensureUserProfile(fbUser);
        setFirebaseProfile(loaded);
      } catch (err) {
        console.error('Failed to load user profile:', err);
        setFirebaseProfile(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  const isDemoMode = Boolean(demoState.activeProfile?.isDemoSession);
  const profile = demoState.activeProfile || firebaseProfile;

  // Reactive profile listener (only for real Firebase users)
  useEffect(() => {
    if (!firebaseProfile?.uid || isDemoMode) return;
    const unsub = onSnapshot(doc(db, 'users', firebaseProfile.uid), (snap) => {
      if (snap.exists()) {
        setFirebaseProfile(snap.data() as UserProfile);
      }
    });
    return () => unsub();
  }, [firebaseProfile?.uid, isDemoMode]);

  // Shared Firestore subscriptions for verified Firebase users
  useEffect(() => {
    if (!firebaseProfile?.uid || isDemoMode) {
      setLiveOrgs([]);
      setLiveDepts([]);
      setLiveDoctors([]);
      setLiveSchedules([]);
      setLiveQueues([]);
      setOwnedAppointments([]);
      setBookedSlotIds(new Set());
      setNotifications([]);
      return;
    }

    const unsubs = [
      onSnapshot(collection(db, 'organizations'), (snap) => {
        setLiveOrgs(snap.docs.map((d) => d.data() as Organization));
      }),
      onSnapshot(collection(db, 'departments'), (snap) => {
        setLiveDepts(snap.docs.map((d) => d.data() as Department));
      }),
      onSnapshot(collection(db, 'doctors'), (snap) => {
        setLiveDoctors(snap.docs.map((d) => d.data() as Doctor));
      }),
      onSnapshot(collection(db, 'doctorSchedules'), (snap) => {
        setLiveSchedules(snap.docs.map((d) => d.data() as DoctorSchedule));
      }),
      onSnapshot(collection(db, 'queues'), (snap) => {
        setLiveQueues(snap.docs.map((d) => d.data() as DoctorQueue));
      }),
      onSnapshot(collection(db, 'appointmentSlots'), (snap) => {
        const taken = new Set<string>();
        snap.docs.forEach((d) => {
          const data = d.data();
          if (data.isBooked === true) {
            taken.add(d.id);
          }
        });
        setBookedSlotIds(taken);
      }),
      onSnapshot(
        query(collection(db, 'appointments'), where('patientId', '==', firebaseProfile.uid)),
        (snap) => {
          setOwnedAppointments(snap.docs.map((d) => d.data() as Appointment));
        }
      ),
      onSnapshot(
        query(collection(db, 'notifications'), where('userId', '==', firebaseProfile.uid)),
        (snap) => {
          const items = snap.docs.map((d) => d.data() as NotificationItem);
          setNotifications(items.reverse());
        }
      ),
    ];

    return () => unsubs.forEach((fn) => fn());
  }, [firebaseProfile?.uid, isDemoMode]);

  // Staff-scoped Firestore subscriptions (strictly aligned with firestore.rules)
  const isStaffWorkspace = Boolean(profile && profile.activeDemoRole !== 'patient');
  useEffect(() => {
    if (!firebaseProfile?.uid || isDemoMode || !isStaffWorkspace) {
      setDemoAppointments([]);
      setLiveConsultRecords([]);
      setAuditLogs([]);
      return;
    }

    const unsubs = [
      onSnapshot(
        query(collection(db, 'appointments'), where('isSyntheticDemo', '==', true)),
        (snap) => {
          setDemoAppointments(snap.docs.map((d) => d.data() as Appointment));
        }
      ),
      onSnapshot(collection(db, 'consultationRecords'), (snap) => {
        setLiveConsultRecords(snap.docs.map((d) => d.data() as ConsultationRecord));
      }),
      onSnapshot(collection(db, 'auditLogs'), (snap) => {
        const logs = snap.docs.map((d) => d.data() as AuditLog);
        setAuditLogs(logs.reverse());
      }),
    ];

    return () => unsubs.forEach((fn) => fn());
  }, [firebaseProfile?.uid, isDemoMode, isStaffWorkspace]);

  const organizations = useMemo(
    () => (isDemoMode ? demoState.organizations : mergeById(liveOrgs, SYNTHETIC_ORGANIZATIONS)),
    [isDemoMode, demoState.organizations, liveOrgs]
  );
  const departments = useMemo(
    () => (isDemoMode ? demoState.departments : mergeById(liveDepts, SYNTHETIC_DEPARTMENTS)),
    [isDemoMode, demoState.departments, liveDepts]
  );
  const doctors = useMemo(
    () => (isDemoMode ? demoState.doctors : mergeById(liveDoctors, SYNTHETIC_DOCTORS)),
    [isDemoMode, demoState.doctors, liveDoctors]
  );
  const schedules = useMemo(
    () => (isDemoMode ? demoState.schedules : mergeById(liveSchedules, SYNTHETIC_DOCTOR_SCHEDULES)),
    [isDemoMode, demoState.schedules, liveSchedules]
  );
  const queues = useMemo(
    () => (isDemoMode ? demoState.queues : mergeById(liveQueues, INITIAL_SYNTHETIC_QUEUES)),
    [isDemoMode, demoState.queues, liveQueues]
  );
  const consultationRecords = useMemo(
    () =>
      isDemoMode
        ? demoState.consultationRecords
        : mergeById(liveConsultRecords, SYNTHETIC_CONSULTATION_RECORDS),
    [isDemoMode, demoState.consultationRecords, liveConsultRecords]
  );

  const appointments = useMemo(() => {
    if (isDemoMode) {
      return demoState.appointments;
    }
    if (!isStaffWorkspace) {
      return ownedAppointments;
    }
    const mergedDemo = mergeById(demoAppointments, SYNTHETIC_APPOINTMENTS);
    return mergeById(ownedAppointments, mergedDemo);
  }, [isDemoMode, demoState.appointments, isStaffWorkspace, ownedAppointments, demoAppointments]);

  const activeBookedSlotIds = isDemoMode ? demoState.bookedSlotIds : bookedSlotIds;
  const activeNotifications = useMemo(
    () =>
      isDemoMode && profile
        ? demoState.notifications.filter((n) => n.userId === profile.uid)
        : notifications,
    [isDemoMode, demoState.notifications, profile, notifications]
  );
  const activeAuditLogs = isDemoMode ? demoState.auditLogs : auditLogs;

  const handleOpenAuth = (intent: AuthEntryIntent) => {
    setAuthIntent(intent);
    setAuthModalOpen(true);
  };

  const handleSignOut = async () => {
    if (isDemoMode) {
      signOutDemoSession();
    }
    if (auth.currentUser) {
      await signOut(auth);
    }
    setFirebaseProfile(null);
    setShowPublicDisplay(false);
    setAssistantOpen(false);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-slate-600 text-sm">
        Loading MedLink...
      </div>
    );
  }

  return (
    <ErrorBoundary>
      {showPublicDisplay ? (
        <PublicQueueDisplay
          organizations={organizations}
          departments={departments}
          doctors={doctors}
          queues={queues}
          onBack={() => setShowPublicDisplay(false)}
          backLabel={profile ? 'Back to Portal' : 'Back to Home'}
        />
      ) : !profile ? (
        <PublicLandingPage
          onOpenAuth={handleOpenAuth}
          onOpenPublicDisplay={() => setShowPublicDisplay(true)}
        />
      ) : profile.activeDemoRole === 'patient' ? (
        <PatientPortal
          profile={profile}
          organizations={organizations}
          departments={departments}
          doctors={doctors}
          schedules={schedules}
          queues={queues}
          appointments={appointments}
          bookedSlotIds={activeBookedSlotIds}
          notifications={activeNotifications}
          onSignOut={handleSignOut}
          onOpenPublicDisplay={() => setShowPublicDisplay(true)}
          onOpenAssistant={() => setAssistantOpen(true)}
        />
      ) : (
        <StaffPortal
          profile={profile}
          organizations={organizations}
          departments={departments}
          doctors={doctors}
          schedules={schedules}
          queues={queues}
          appointments={appointments}
          consultationRecords={consultationRecords}
          auditLogs={activeAuditLogs}
          bookedSlotIds={activeBookedSlotIds}
          onSignOut={handleSignOut}
          onOpenPublicDisplay={() => setShowPublicDisplay(true)}
          onOpenAssistant={() => setAssistantOpen(true)}
        />
      )}

      <AuthModal
        open={authModalOpen}
        initialIntent={authIntent}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(loadedProfile) => {
          if (loadedProfile.isDemoSession) {
            setDemoState(getDemoState());
          } else {
            signOutDemoSession();
            setFirebaseProfile(loadedProfile);
          }
          setAuthModalOpen(false);
        }}
      />

      <AssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        profile={profile}
        organizations={organizations}
        departments={departments}
        doctors={doctors}
        queues={queues}
        appointments={appointments}
      />
    </ErrorBoundary>
  );
}
