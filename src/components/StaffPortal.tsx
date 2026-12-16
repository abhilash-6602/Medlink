import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Settings,
  Stethoscope,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  bookAppointmentAtomic,
  buildQueueId,
  buildSlotId,
  cancelAppointmentAtomic,
  getDepartmentName,
  getDoctorById,
  getOrgById,
  performStaffQueueAction,
  rescheduleAppointmentAtomic,
  saveDepartmentConfig,
  saveDoctorConfig,
  seedLiveDemoQueuesToFirestore,
  updateDoctorAvailability,
  updateDoctorScheduleAndDuration,
  updateOrganizationSettings,
  updateUserWorkspacePreferences,
  WAITING_TIME_DISCLAIMER,
} from '../lib/queueEngine';
import { STANDARD_SLOTS, SYNTHETIC_PATIENTS, TODAY_ISO } from '../data/syntheticDataset';
import {
  Appointment,
  AppointmentStatus,
  AuditLog,
  ConsultationMode,
  ConsultationRecord,
  Department,
  Doctor,
  DoctorAvailabilityStatus,
  DoctorQueue,
  DoctorSchedule,
  Organization,
  UserProfile,
  UserRole,
} from '../types/medibridge';

export type StaffNavTab =
  | 'dashboard'
  | 'registration'
  | 'live_queue'
  | 'doctors_departments'
  | 'schedule'
  | 'settings';

interface StaffPortalProps {
  profile: UserProfile;
  organizations: Organization[];
  departments: Department[];
  doctors: Doctor[];
  schedules: DoctorSchedule[];
  queues: DoctorQueue[];
  appointments: Appointment[];
  consultationRecords: ConsultationRecord[];
  auditLogs: AuditLog[];
  bookedSlotIds: Set<string>;
  onSignOut: () => void;
  onOpenPublicDisplay: () => void;
  onOpenAssistant: () => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  patient: 'Patient',
  doctor: 'Doctor',
  receptionist: 'Receptionist',
  hospital_admin: 'Hospital Admin',
  platform_admin: 'Platform Admin',
};

const STATUS_BADGE: Record<AppointmentStatus, string> = {
  booked: 'bg-sky-50 text-sky-800 border-sky-200',
  rescheduled: 'bg-sky-50 text-sky-800 border-sky-200',
  checked_in: 'bg-teal-50 text-teal-800 border-teal-200',
  waiting: 'bg-amber-50 text-amber-800 border-amber-200',
  called: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  in_consultation: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  completed: 'bg-slate-100 text-slate-700 border-slate-200',
  cancelled: 'bg-rose-50 text-rose-800 border-rose-200',
  no_show: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const StaffPortal: React.FC<StaffPortalProps> = ({
  profile,
  organizations,
  departments,
  doctors,
  schedules,
  queues,
  appointments,
  consultationRecords,
  auditLogs,
  bookedSlotIds,
  onSignOut,
  onOpenPublicDisplay,
  onOpenAssistant,
}) => {
  const [activeTab, setActiveTab] = useState<StaffNavTab>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [selectedOrgId, setSelectedOrgId] = useState<string>(
    profile.demoOrgId || organizations[0]?.id || 'org_kims_jubilee'
  );

  const activeOrg = useMemo(
    () => getOrgById(selectedOrgId, organizations) || organizations[0],
    [selectedOrgId, organizations]
  );

  const orgDoctors = useMemo(
    () => doctors.filter((d) => d.organizationId === activeOrg?.id),
    [doctors, activeOrg]
  );

  const [selectedDoctorId, setSelectedDoctorId] = useState<string>(
    profile.demoDoctorId || orgDoctors[0]?.id || doctors[0]?.id || ''
  );

  const activeDoctor = useMemo(() => {
    const found = orgDoctors.find((d) => d.id === selectedDoctorId);
    return found || orgDoctors[0] || doctors[0];
  }, [orgDoctors, selectedDoctorId, doctors]);

  useEffect(() => {
    if (orgDoctors.length === 0) return;
    if (!orgDoctors.some((d) => d.id === selectedDoctorId)) {
      setSelectedDoctorId(orgDoctors[0].id);
    }
  }, [orgDoctors, selectedDoctorId]);

  // ---------------------------------------------------------------------------
  // Dashboard KPIs & Operational Analytics
  // ---------------------------------------------------------------------------
  const orgTodayAppointments = useMemo(() => {
    const scoped =
      profile.activeDemoRole === 'platform_admin'
        ? appointments
        : appointments.filter((a) => a.organizationId === activeOrg?.id);
    return scoped.filter((a) => a.date === TODAY_ISO);
  }, [appointments, activeOrg, profile.activeDemoRole]);

  const kpis = useMemo(() => {
    const total = orgTodayAppointments.length;
    const waiting = orgTodayAppointments.filter((a) =>
      ['checked_in', 'waiting', 'called'].includes(a.status)
    ).length;
    const inConsult = orgTodayAppointments.filter((a) => a.status === 'in_consultation').length;
    const completed = orgTodayAppointments.filter((a) => a.status === 'completed').length;
    const cancelled = orgTodayAppointments.filter((a) => a.status === 'cancelled').length;
    const noShow = orgTodayAppointments.filter((a) => a.status === 'no_show').length;
    const upcoming = orgTodayAppointments.filter((a) =>
      ['booked', 'rescheduled'].includes(a.status)
    ).length;
    return { total, waiting, inConsult, completed, cancelled, noShow, upcoming };
  }, [orgTodayAppointments]);

  const avgObservedDuration = useMemo(() => {
    const scoped = consultationRecords.filter(
      (c) =>
        profile.activeDemoRole === 'platform_admin' || c.organizationId === activeOrg?.id
    );
    if (scoped.length === 0) return activeDoctor?.avgConsultationMinutes || 12;
    const sum = scoped.reduce((acc, item) => acc + item.durationMinutes, 0);
    return Math.round(sum / scoped.length);
  }, [consultationRecords, activeOrg, profile.activeDemoRole, activeDoctor]);

  // ---------------------------------------------------------------------------
  // Patient Registration (Walk-In & Scheduled) State
  // ---------------------------------------------------------------------------
  const [regType, setRegType] = useState<'walk_in' | 'scheduled'>('walk_in');
  const [regPatientChoice, setRegPatientChoice] = useState<string>(SYNTHETIC_PATIENTS[0].id);
  const [regCustomName, setRegCustomName] = useState<string>('');
  const [regDoctorId, setRegDoctorId] = useState<string>(orgDoctors[0]?.id || doctors[0]?.id || '');
  const [regDate, setRegDate] = useState<string>(TODAY_ISO);
  const [regSlot, setRegSlot] = useState<string>(STANDARD_SLOTS[0]);
  const [regMode, setRegMode] = useState<ConsultationMode>('in_person');
  const [regBusy, setRegBusy] = useState(false);
  const [regFeedback, setRegFeedback] = useState<string | null>(null);
  const [regError, setRegError] = useState<string | null>(null);

  const handleRegisterPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    const doc = getDoctorById(regDoctorId, doctors);
    if (!doc) return;

    setRegBusy(true);
    setRegFeedback(null);
    setRegError(null);

    const syntheticPat = SYNTHETIC_PATIENTS.find((p) => p.id === regPatientChoice);
    const patientLabel = regCustomName.trim() || syntheticPat?.label || 'Walk-In Patient';
    const patientId = regCustomName.trim()
      ? `walkin_${Date.now()}`
      : syntheticPat?.id || `walkin_${Date.now()}`;
    const slotValue = regType === 'walk_in' ? 'Walk-In' : regSlot;

    try {
      const created = await bookAppointmentAtomic({
        patientId,
        patientLabel,
        doctor: doc,
        organization: activeOrg,
        date: regDate,
        scheduledSlot: slotValue,
        consultationMode: regMode,
        isWalkIn: regType === 'walk_in',
        actorId: profile.uid,
        actorRole: profile.activeDemoRole,
      });
      setRegFeedback(
        `Registered ${patientLabel} (${regType === 'walk_in' ? 'Walk-In Checked In' : 'Scheduled'}) — Token ${created.tokenNumber}.`
      );
      setRegCustomName('');
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Unable to register patient.');
    } finally {
      setRegBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Live Queue Management State
  // ---------------------------------------------------------------------------
  const [queueBusy, setQueueBusy] = useState(false);
  const [queueMsg, setQueueMsg] = useState<string | null>(null);
  const [delayInput, setDelayInput] = useState<number>(10);
  const [breakNoteInput, setBreakNoteInput] = useState<string>('');
  const [rescheduleAppt, setRescheduleAppt] = useState<Appointment | null>(null);
  const [rescheduleSlot, setRescheduleSlot] = useState<string>('');

  const activeQueue: DoctorQueue = useMemo(() => {
    const qId = buildQueueId(activeDoctor?.id || 'doc_arjun_rao', TODAY_ISO);
    return (
      queues.find((q) => q.id === qId) || {
        id: qId,
        doctorId: activeDoctor?.id || 'doc_arjun_rao',
        organizationId: activeOrg?.id || 'org_kims_jubilee',
        departmentId: activeDoctor?.departmentId || 'cardiology',
        date: TODAY_ISO,
        status: 'active',
        currentServingToken: '',
        nextTokenSequence: 1,
        delayMinutes: 0,
        breakNote: '',
        avgConsultationMinutes: activeDoctor?.avgConsultationMinutes || 12,
        activeRemainingMinutes: 0,
        waitingTokens: [],
        isSyntheticDemo: true,
      }
    );
  }, [queues, activeDoctor, activeOrg]);

  const queueAppointments = useMemo(() => {
    return appointments
      .filter((a) => a.doctorId === activeDoctor?.id && a.date === TODAY_ISO)
      .sort((a, b) => a.tokenSequence - b.tokenSequence);
  }, [appointments, activeDoctor]);

  const handleSyncDemoQueues = async () => {
    setQueueBusy(true);
    setQueueMsg(null);
    try {
      const count = await seedLiveDemoQueuesToFirestore(profile.uid);
      setQueueMsg(
        count > 0
          ? `Synchronized ${count} sample live queue records to Firestore.`
          : 'Sample live queues are already synchronized in Firestore.'
      );
    } catch (err) {
      setQueueMsg(err instanceof Error ? err.message : 'Failed to sync sample queues.');
    } finally {
      setQueueBusy(false);
    }
  };

  const runQueueAction = async (
    action: Parameters<typeof performStaffQueueAction>[0]['action'],
    targetAppointment?: Appointment,
    customDelay?: number,
    customNote?: string
  ) => {
    setQueueBusy(true);
    setQueueMsg(null);
    try {
      await performStaffQueueAction({
        action,
        queue: activeQueue,
        appointments: queueAppointments,
        targetAppointment,
        delayMinutes: customDelay,
        breakNote: customNote,
        actorId: profile.uid,
        actorRole: profile.activeDemoRole,
      });
      setQueueMsg(`Queue action "${action.replace(/_/g, ' ')}" completed.`);
    } catch (err) {
      setQueueMsg(err instanceof Error ? err.message : 'Unable to update queue.');
    } finally {
      setQueueBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Doctors & Departments State
  // ---------------------------------------------------------------------------
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptDesc, setDeptDesc] = useState('');
  const [newDocName, setNewDocName] = useState('');
  const [newDocQual, setNewDocQual] = useState('MBBS, MD');
  const [newDocDept, setNewDocDept] = useState('general-medicine');
  const [newDocFee, setNewDocFee] = useState(500);
  const [newDocMins, setNewDocMins] = useState(12);
  const [editingDoc, setEditingDoc] = useState<Doctor | null>(null);
  const [editDocMins, setEditDocMins] = useState(12);
  const [editDocFee, setEditDocFee] = useState(500);
  const [editDocAvail, setEditDocAvail] = useState<DoctorAvailabilityStatus>('available');
  const [editStartTime, setEditStartTime] = useState('09:00 AM');
  const [editEndTime, setEditEndTime] = useState('05:30 PM');
  const [configMsg, setConfigMsg] = useState<string | null>(null);

  const handleAddDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !deptName.trim() || !deptCode.trim()) return;
    try {
      await saveDepartmentConfig({
        organizationId: activeOrg.id,
        name: deptName,
        code: deptCode,
        description: deptDesc || 'Outpatient specialty department.',
        actorId: profile.uid,
        actorRole: profile.activeDemoRole,
      });
      setConfigMsg(`Added department ${deptName}.`);
      setDeptName('');
      setDeptCode('');
      setDeptDesc('');
    } catch (err) {
      setConfigMsg(err instanceof Error ? err.message : 'Unable to save department.');
    }
  };

  const handleAddDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !newDocName.trim()) return;
    try {
      await saveDoctorConfig({
        ownerId: profile.uid,
        organizationId: activeOrg.id,
        departmentId: newDocDept,
        name: newDocName,
        qualifications: newDocQual,
        registrationNo: `TSMC-${Math.floor(50000 + Math.random() * 9000)}`,
        specialization: getDepartmentName(newDocDept, departments),
        consultationFee: newDocFee,
        avgConsultationMinutes: newDocMins,
        experienceYears: 8,
        actorRole: profile.activeDemoRole,
      });
      setConfigMsg(`Added doctor ${newDocName}.`);
      setNewDocName('');
    } catch (err) {
      setConfigMsg(err instanceof Error ? err.message : 'Unable to add doctor.');
    }
  };

  const handleSaveDoctorSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoc) return;
    try {
      await updateDoctorScheduleAndDuration({
        doctor: editingDoc,
        avgConsultationMinutes: editDocMins,
        consultationFee: editDocFee,
        availabilityStatus: editDocAvail,
        startTime: editStartTime,
        endTime: editEndTime,
        breakStart: '01:00 PM',
        breakEnd: '02:00 PM',
        actorId: profile.uid,
        actorRole: profile.activeDemoRole,
      });
      setConfigMsg(`Updated schedule & duration for ${editingDoc.name}.`);
      setEditingDoc(null);
    } catch (err) {
      setConfigMsg(err instanceof Error ? err.message : 'Unable to update doctor schedule.');
    }
  };

  // ---------------------------------------------------------------------------
  // Appointment Schedule (Daily / Weekly View) State
  // ---------------------------------------------------------------------------
  const [scheduleRange, setScheduleRange] = useState<'daily' | 'weekly'>('daily');
  const [schedDoctorFilter, setSchedDoctorFilter] = useState<string>('all');
  const [schedDeptFilter, setSchedDeptFilter] = useState<string>('all');
  const [schedStatusFilter, setSchedStatusFilter] = useState<string>('all');

  const filteredScheduleAppointments = useMemo(() => {
    const weekLimit = new Date();
    weekLimit.setDate(weekLimit.getDate() + 7);
    const weekEndIso = weekLimit.toISOString().slice(0, 10);

    return appointments.filter((a) => {
      if (
        profile.activeDemoRole !== 'platform_admin' &&
        a.organizationId !== activeOrg?.id
      ) {
        return false;
      }
      if (scheduleRange === 'daily' && a.date !== TODAY_ISO) return false;
      if (scheduleRange === 'weekly' && (a.date < TODAY_ISO || a.date > weekEndIso)) return false;
      if (schedDoctorFilter !== 'all' && a.doctorId !== schedDoctorFilter) return false;
      if (schedDeptFilter !== 'all' && a.departmentId !== schedDeptFilter) return false;
      if (schedStatusFilter !== 'all' && a.status !== schedStatusFilter) return false;
      return true;
    });
  }, [
    appointments,
    profile.activeDemoRole,
    activeOrg,
    scheduleRange,
    schedDoctorFilter,
    schedDeptFilter,
    schedStatusFilter,
  ]);

  // ---------------------------------------------------------------------------
  // Settings State
  // ---------------------------------------------------------------------------
  const [orgHours, setOrgHours] = useState(activeOrg?.operatingHours || '08:00 AM - 08:00 PM');
  const [orgPhone, setOrgPhone] = useState(activeOrg?.phone || '');
  const [settingsSaved, setSettingsSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    setOrgHours(activeOrg.operatingHours || '08:00 AM - 08:00 PM');
    setOrgPhone(activeOrg.phone || '');
    setSettingsSaved(null);
  }, [activeOrg?.id, activeOrg?.operatingHours, activeOrg?.phone]);

  useEffect(() => {
    if (orgDoctors.length === 0) return;
    if (!orgDoctors.some((d) => d.id === regDoctorId)) {
      setRegDoctorId(orgDoctors[0].id);
    }
  }, [orgDoctors, regDoctorId]);

  const handleSaveOrgSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    try {
      await updateOrganizationSettings({
        organization: activeOrg,
        operatingHours: orgHours,
        phone: orgPhone || activeOrg.phone,
        actorId: profile.uid,
        actorRole: profile.activeDemoRole,
      });
      setSettingsSaved(`Saved operating settings for ${activeOrg.name}.`);
    } catch (err) {
      setSettingsSaved(err instanceof Error ? err.message : 'Unable to save facility settings.');
    }
  };

  const navItems: Array<{ id: StaffNavTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'registration', label: 'Patient Registration', icon: <UserPlus className="h-4 w-4" /> },
    { id: 'live_queue', label: 'Live Queue Management', icon: <Clock className="h-4 w-4" /> },
    { id: 'doctors_departments', label: 'Doctors & Departments', icon: <Stethoscope className="h-4 w-4" /> },
    { id: 'schedule', label: 'Appointment Schedule', icon: <Calendar className="h-4 w-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="h-4 w-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col lg:flex-row">
      {/* Persistent Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Activity className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-slate-900 truncate">MedLink</p>
            <p className="text-[11px] text-[#0F766E] font-semibold">
              {ROLE_LABELS[profile.activeDemoRole]} Portal{profile.isDemoSession ? ' · Demo' : ''}
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Staff portal navigation">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3 space-y-2">
          <button
            type="button"
            onClick={onOpenPublicDisplay}
            className="flex w-full items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Monitor className="h-4 w-4 text-[#0F766E]" />
            <span>Public Queue Display</span>
          </button>
          <button
            type="button"
            onClick={() =>
              updateUserWorkspacePreferences(profile.uid, { activeDemoRole: 'patient' })
            }
            className="flex w-full items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Users className="h-4 w-4 text-[#0F766E]" />
            <span>Switch to Patient View</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileNavOpen(false)} />
          <div className="relative z-10 flex w-64 flex-col bg-white border-r border-slate-200">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <span className="font-display font-bold text-slate-900">Staff Portal</span>
              <button type="button" onClick={() => setMobileNavOpen(false)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                    activeTab === item.id ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
            <div className="border-t border-slate-200 p-3 space-y-2">
              <button
                type="button"
                onClick={() =>
                  updateUserWorkspacePreferences(profile.uid, { activeDemoRole: 'patient' })
                }
                className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700"
              >
                <Users className="h-4 w-4" />
                <span>Switch to Patient View</span>
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-600"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex flex-wrap min-h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="font-display text-base font-bold text-slate-900 sm:text-lg">
                {navItems.find((n) => n.id === activeTab)?.label}
              </h1>
              <p className="text-[11px] text-slate-500 truncate max-w-xs sm:max-w-md">
                {activeOrg?.name}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Organization Selector */}
            <select
              aria-label="Active Hospital or Clinic"
              value={activeOrg?.id || ''}
              onChange={(e) => {
                setSelectedOrgId(e.target.value);
                const firstDoc = doctors.find((d) => d.organizationId === e.target.value);
                if (firstDoc) {
                  setSelectedDoctorId(firstDoc.id);
                  setRegDoctorId(firstDoc.id);
                }
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 max-w-52"
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name.replace(' (Synthetic Demo)', '')}
                </option>
              ))}
            </select>

            {/* Demo Role Switcher */}
            <select
              aria-label="Staff Role Switcher"
              value={profile.activeDemoRole}
              onChange={(e) =>
                updateUserWorkspacePreferences(profile.uid, {
                  activeDemoRole: e.target.value as UserRole,
                })
              }
              className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value="receptionist">Role: Receptionist</option>
              <option value="doctor">Role: Doctor</option>
              <option value="hospital_admin">Role: Hospital Admin</option>
              <option value="platform_admin">Role: Platform Admin</option>
            </select>

            <button
              type="button"
              onClick={onOpenAssistant}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5 text-[#0F766E]" />
              <span className="hidden sm:inline">AI Help</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* 1. STAFF DASHBOARD */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              {/* KPI Strip */}
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Total Today</p>
                  <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
                    {kpis.total}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Patients Waiting</p>
                  <p className="mt-1 font-mono-tabular text-2xl font-bold text-amber-700">
                    {kpis.waiting}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">In Consultation</p>
                  <p className="mt-1 font-mono-tabular text-2xl font-bold text-[#0F766E]">
                    {kpis.inConsult}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Completed</p>
                  <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
                    {kpis.completed}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Upcoming Booked</p>
                  <p className="mt-1 font-mono-tabular text-2xl font-bold text-sky-700">
                    {kpis.upcoming}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Cancelled / No-Show</p>
                  <p className="mt-1 font-mono-tabular text-2xl font-bold text-rose-700">
                    {kpis.cancelled + kpis.noShow}
                  </p>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="font-display text-sm font-bold uppercase tracking-wide text-slate-500">
                  Quick Operational Actions
                </h2>
                <div className="mt-3 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('registration')}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D655E] cursor-pointer"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>Register Patient</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('live_queue')}
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <Clock className="h-4 w-4" />
                    <span>Open Live Queue</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('schedule')}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Calendar className="h-4 w-4" />
                    <span>View Appointments</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('doctors_departments')}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Stethoscope className="h-4 w-4" />
                    <span>Manage Doctor Schedules</span>
                  </button>
                </div>
              </div>

              {/* Doctor Availability & Department Queue Overview */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Doctor Availability Overview
                  </h2>
                  <div className="divide-y divide-slate-100">
                    {orgDoctors.map((doc) => (
                      <div key={doc.id} className="flex items-center justify-between py-2.5 text-sm">
                        <div>
                          <p className="font-semibold text-slate-900">{doc.name}</p>
                          <p className="text-xs text-slate-500">
                            {getDepartmentName(doc.departmentId, departments)} · {doc.avgConsultationMinutes} min avg
                          </p>
                        </div>
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold capitalize text-slate-700">
                          {doc.availabilityStatus.replace(/_/g, ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-slate-900">
                      Department Queue & Operational Analytics
                    </h2>
                    <span className="font-mono-tabular text-xs font-semibold text-[#0F766E]">
                      Avg Consult: {avgObservedDuration}m
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {queues
                      .filter(
                        (q) =>
                          profile.activeDemoRole === 'platform_admin' ||
                          q.organizationId === activeOrg?.id
                      )
                      .map((q) => {
                        const doc = getDoctorById(q.doctorId, doctors);
                        return (
                          <div key={q.id} className="flex items-center justify-between py-2.5 text-sm">
                            <div>
                              <p className="font-semibold text-slate-900">
                                {getDepartmentName(q.departmentId, departments)}
                              </p>
                              <p className="text-xs text-slate-500">{doc?.name || q.doctorId}</p>
                            </div>
                            <div className="text-right font-mono-tabular text-xs">
                              <p className="font-bold text-[#0F766E]">
                                Serving: {q.currentServingToken || '—'}
                              </p>
                              <p className="text-slate-500">
                                {q.waitingTokens.length} waiting · {q.status === 'paused' ? 'Paused' : 'Active'}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. PATIENT REGISTRATION (WALK-IN & SCHEDULED) */}
          {activeTab === 'registration' && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 max-w-3xl space-y-6">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Patient Registration Desk
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Register walk-in arrivals into the live waiting queue or create scheduled outpatient bookings.
                </p>
              </div>

              <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setRegType('walk_in')}
                  className={`rounded-lg px-4 py-2 cursor-pointer ${
                    regType === 'walk_in' ? 'bg-white text-[#0F766E] shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Walk-In Registration (Auto Check-In)
                </button>
                <button
                  type="button"
                  onClick={() => setRegType('scheduled')}
                  className={`rounded-lg px-4 py-2 cursor-pointer ${
                    regType === 'scheduled' ? 'bg-white text-[#0F766E] shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Scheduled Appointment
                </button>
              </div>

              {regFeedback && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{regFeedback}</span>
                </div>
              )}
              {regError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{regError}</span>
                </div>
              )}

              <form onSubmit={handleRegisterPatient} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Sample Synthetic Patient
                    </label>
                    <select
                      value={regPatientChoice}
                      onChange={(e) => setRegPatientChoice(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {SYNTHETIC_PATIENTS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} ({p.locality})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Or Custom Demo Patient Name
                    </label>
                    <input
                      type="text"
                      value={regCustomName}
                      onChange={(e) => setRegCustomName(e.target.value)}
                      placeholder="Optional walk-in name"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Doctor & Department
                    </label>
                    <select
                      value={regDoctorId}
                      onChange={(e) => setRegDoctorId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {orgDoctors.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} — {getDepartmentName(d.departmentId, departments)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Visit Date
                    </label>
                    <input
                      type="date"
                      value={regDate}
                      min={TODAY_ISO}
                      onChange={(e) => setRegDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm"
                    />
                  </div>

                  {regType === 'scheduled' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Available Slot
                      </label>
                      <select
                        value={regSlot}
                        onChange={(e) => setRegSlot(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm"
                      >
                        {STANDARD_SLOTS.map((slot) => {
                          const taken = bookedSlotIds.has(buildSlotId(regDoctorId, regDate, slot));
                          return (
                            <option key={slot} value={slot} disabled={taken}>
                              {slot} {taken ? '(Booked)' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Consultation Mode
                    </label>
                    <select
                      value={regMode}
                      onChange={(e) => setRegMode(e.target.value as ConsultationMode)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="in_person">In-Person Visit</option>
                      <option value="video">Video Consultation</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={regBusy}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0D655E] disabled:opacity-60 cursor-pointer"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>
                    {regBusy
                      ? 'Generating Token...'
                      : regType === 'walk_in'
                      ? 'Register Walk-In & Generate Token'
                      : 'Confirm Scheduled Booking'}
                  </span>
                </button>
              </form>
            </div>
          )}

          {/* 3. LIVE QUEUE MANAGEMENT */}
          {activeTab === 'live_queue' && (
            <div className="space-y-6">
              {/* Top Queue Controls */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-slate-500">
                        Active Doctor Queue
                      </label>
                      <select
                        value={activeDoctor?.id || ''}
                        onChange={(e) => setSelectedDoctorId(e.target.value)}
                        className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-900"
                      >
                        {orgDoctors.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({getDepartmentName(d.departmentId, departments)})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-slate-500">
                        Doctor Availability
                      </label>
                      <select
                        value={activeDoctor?.availabilityStatus || 'available'}
                        onChange={(e) => {
                          if (!activeDoctor) return;
                          updateDoctorAvailability(
                            activeDoctor.id,
                            e.target.value as DoctorAvailabilityStatus,
                            profile.uid,
                            profile.activeDemoRole
                          );
                        }}
                        className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800"
                      >
                        <option value="available">Available</option>
                        <option value="in_consultation">In Consultation</option>
                        <option value="on_break">On Break</option>
                        <option value="delayed">Delayed</option>
                        <option value="offline">Offline</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!profile.isDemoSession && (
                      <button
                        type="button"
                        disabled={queueBusy}
                        onClick={handleSyncDemoQueues}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Sync Sample Live Queues</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={queueBusy}
                      onClick={() => runQueueAction('call_next')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D655E] cursor-pointer"
                    >
                      <PlayCircle className="h-4 w-4" />
                      <span>Call Next Token</span>
                    </button>
                  </div>
                </div>

                {/* Queue Status & Delay / Pause Controls */}
                <div className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
                  <div>
                    <p className="text-xs text-slate-500">Currently Serving</p>
                    <p className="font-mono-tabular text-lg font-bold text-[#0F766E]">
                      {activeQueue.currentServingToken || 'None'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Waiting Tokens</p>
                    <p className="font-mono-tabular text-lg font-bold text-slate-900">
                      {activeQueue.waitingTokens.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Queue State</p>
                    <p className="text-sm font-bold text-slate-900 capitalize">
                      {activeQueue.status}
                      {activeQueue.delayMinutes > 0 ? ` (+${activeQueue.delayMinutes}m delay)` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {activeQueue.status === 'active' ? (
                      <button
                        type="button"
                        disabled={queueBusy}
                        onClick={() =>
                          runQueueAction(
                            'pause_queue',
                            undefined,
                            undefined,
                            breakNoteInput || 'Scheduled doctor break'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 cursor-pointer"
                      >
                        <PauseCircle className="h-3.5 w-3.5" />
                        <span>Pause Queue</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={queueBusy}
                        onClick={() => runQueueAction('resume_queue')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 cursor-pointer"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        <span>Resume Queue</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Delay Buffer Input */}
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs">
                  <span className="font-semibold text-slate-700">Set Delay Buffer:</span>
                  <input
                    type="number"
                    min={0}
                    max={180}
                    value={delayInput}
                    onChange={(e) => setDelayInput(Number(e.target.value))}
                    className="w-20 rounded-lg border border-slate-300 px-2.5 py-1 font-mono-tabular"
                  />
                  <span className="text-slate-500">mins</span>
                  <input
                    type="text"
                    value={breakNoteInput}
                    onChange={(e) => setBreakNoteInput(e.target.value)}
                    placeholder="Optional note (e.g., Ward round)"
                    className="rounded-lg border border-slate-300 px-2.5 py-1 flex-1 min-w-44"
                  />
                  <button
                    type="button"
                    disabled={queueBusy}
                    onClick={() => runQueueAction('set_delay', undefined, delayInput, breakNoteInput)}
                    className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1 font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                  >
                    Apply Delay
                  </button>
                </div>

                {queueMsg && (
                  <p className="text-xs font-semibold text-[#0F766E]">{queueMsg}</p>
                )}
              </div>

              {/* Queue Appointment Roster */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 px-5 py-3 flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Today&apos;s Queue Roster ({queueAppointments.length})
                  </h2>
                  <span className="text-xs text-slate-500">{WAITING_TIME_DISCLAIMER}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Token</th>
                        <th className="px-4 py-3 font-semibold">Patient</th>
                        <th className="px-4 py-3 font-semibold">Slot</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {queueAppointments.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                            No queue appointments for this doctor today. Use Patient Registration or Sync Sample Live Queues.
                          </td>
                        </tr>
                      ) : (
                        queueAppointments.map((appt) => (
                          <tr key={appt.id} className="hover:bg-slate-50/60">
                            <td className="px-4 py-3 font-mono-tabular font-bold text-slate-900">
                              {appt.tokenNumber}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900">{appt.patientLabel}</p>
                              <p className="text-[11px] text-slate-500">
                                {appt.isWalkIn ? 'Walk-In' : 'Scheduled'}
                              </p>
                            </td>
                            <td className="px-4 py-3 font-mono-tabular text-slate-600">
                              {appt.scheduledSlot}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold capitalize ${STATUS_BADGE[appt.status]}`}
                              >
                                {appt.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap gap-1.5">
                                {(appt.status === 'booked' || appt.status === 'rescheduled') && (
                                  <button
                                    type="button"
                                    disabled={queueBusy}
                                    onClick={() => runQueueAction('check_in', appt)}
                                    className="rounded border border-teal-300 bg-teal-50 px-2 py-1 font-semibold text-teal-800 cursor-pointer"
                                  >
                                    Check In
                                  </button>
                                )}
                                {['waiting', 'checked_in', 'called'].includes(appt.status) && (
                                  <button
                                    type="button"
                                    disabled={queueBusy}
                                    onClick={() => runQueueAction('start_consultation', appt)}
                                    className="rounded border border-sky-300 bg-sky-50 px-2 py-1 font-semibold text-sky-800 cursor-pointer"
                                  >
                                    Start Consult
                                  </button>
                                )}
                                {(appt.status === 'in_consultation' || appt.status === 'called') && (
                                  <button
                                    type="button"
                                    disabled={queueBusy}
                                    onClick={() => runQueueAction('complete_consultation', appt)}
                                    className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 font-semibold text-emerald-800 cursor-pointer"
                                  >
                                    Complete
                                  </button>
                                )}
                                {!['completed', 'cancelled', 'no_show'].includes(appt.status) && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={queueBusy}
                                      onClick={() => runQueueAction('mark_no_show', appt)}
                                      className="rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 cursor-pointer"
                                    >
                                      No-Show
                                    </button>
                                    <button
                                      type="button"
                                      disabled={queueBusy}
                                      onClick={() => {
                                        setRescheduleAppt(appt);
                                        setRescheduleSlot('');
                                      }}
                                      className="rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 cursor-pointer"
                                    >
                                      Reschedule
                                    </button>
                                    <button
                                      type="button"
                                      disabled={queueBusy}
                                      onClick={async () => {
                                        setQueueBusy(true);
                                        setQueueMsg(null);
                                        try {
                                          await cancelAppointmentAtomic(
                                            appt,
                                            profile.uid,
                                            profile.activeDemoRole
                                          );
                                          setQueueMsg(`Cancelled token ${appt.tokenNumber}.`);
                                        } catch (err) {
                                          setQueueMsg(
                                            err instanceof Error
                                              ? err.message
                                              : 'Unable to cancel appointment.'
                                          );
                                        } finally {
                                          setQueueBusy(false);
                                        }
                                      }}
                                      className="rounded border border-rose-200 bg-rose-50 px-2 py-1 font-semibold text-rose-700 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Staff Audit Logs */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Queue & Administrative Audit Trail
                </h3>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                  {auditLogs.slice(0, 10).map((log) => (
                    <div key={log.id} className="py-2 flex items-center justify-between gap-4">
                      <div>
                        <span className="font-mono-tabular font-semibold text-slate-800">
                          {log.action}
                        </span>
                        <span className="mx-2 text-slate-300">·</span>
                        <span className="text-slate-600">{log.details}</span>
                      </div>
                      <span className="shrink-0 text-[11px] uppercase text-slate-400">
                        {log.actorRole}
                      </span>
                    </div>
                  ))}
                  {auditLogs.length === 0 && (
                    <p className="py-3 text-slate-500">
                      Staff actions performed in this session are logged here.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. DOCTORS & DEPARTMENTS */}
          {activeTab === 'doctors_departments' && (
            <div className="space-y-6">
              {configMsg && (
                <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs font-semibold text-teal-900">
                  {configMsg}
                </div>
              )}

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Add Department */}
                <form
                  onSubmit={handleAddDepartment}
                  className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                >
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Add Department to {activeOrg?.name.replace(' (Synthetic Demo)', '')}
                  </h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input
                      type="text"
                      required
                      value={deptName}
                      onChange={(e) => setDeptName(e.target.value)}
                      placeholder="Department Name"
                      className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      required
                      value={deptCode}
                      onChange={(e) => setDeptCode(e.target.value)}
                      placeholder="Code (e.g. PUL)"
                      className="rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm uppercase"
                    />
                  </div>
                  <input
                    type="text"
                    value={deptDesc}
                    onChange={(e) => setDeptDesc(e.target.value)}
                    placeholder="Department summary description"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Save Department</span>
                  </button>
                </form>

                {/* Add Doctor */}
                <form
                  onSubmit={handleAddDoctor}
                  className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                >
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Add Doctor & Consultation Settings
                  </h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      value={newDocName}
                      onChange={(e) => setNewDocName(e.target.value)}
                      placeholder="Doctor Full Name"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      value={newDocQual}
                      onChange={(e) => setNewDocQual(e.target.value)}
                      placeholder="Qualifications"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <select
                      value={newDocDept}
                      onChange={(e) => setNewDocDept(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={newDocFee}
                        onChange={(e) => setNewDocFee(Number(e.target.value))}
                        placeholder="Fee ₹"
                        className="rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm"
                      />
                      <input
                        type="number"
                        value={newDocMins}
                        onChange={(e) => setNewDocMins(Number(e.target.value))}
                        placeholder="Mins"
                        className="rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Doctor</span>
                  </button>
                </form>
              </div>

              {/* Doctors Directory */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 px-5 py-3">
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Assigned Doctors & Operating Schedules
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Doctor</th>
                        <th className="px-4 py-3 font-semibold">Department</th>
                        <th className="px-4 py-3 font-semibold">Consult Duration</th>
                        <th className="px-4 py-3 font-semibold">Fee</th>
                        <th className="px-4 py-3 font-semibold">Hours</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orgDoctors.map((doc) => {
                        const sched = schedules.find((s) => s.doctorId === doc.id);
                        return (
                          <tr key={doc.id}>
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900">{doc.name}</p>
                              <p className="text-[11px] text-slate-500">{doc.qualifications}</p>
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              {getDepartmentName(doc.departmentId, departments)}
                            </td>
                            <td className="px-4 py-3 font-mono-tabular">
                              {doc.avgConsultationMinutes} mins
                            </td>
                            <td className="px-4 py-3 font-mono-tabular">₹{doc.consultationFee}</td>
                            <td className="px-4 py-3 font-mono-tabular text-slate-600">
                              {sched ? `${sched.startTime} – ${sched.endTime}` : '09:00 AM – 05:30 PM'}
                            </td>
                            <td className="px-4 py-3 capitalize">{doc.availabilityStatus.replace(/_/g, ' ')}</td>
                            <td className="px-4 py-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDoc(doc);
                                  setEditDocMins(doc.avgConsultationMinutes);
                                  setEditDocFee(doc.consultationFee);
                                  setEditDocAvail(doc.availabilityStatus);
                                  setEditStartTime(sched?.startTime || '09:00 AM');
                                  setEditEndTime(sched?.endTime || '05:30 PM');
                                }}
                                className="rounded border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Edit Schedule
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 5. APPOINTMENT SCHEDULE (DAILY / WEEKLY READ-ONLY FILTERED VIEW) */}
          {activeTab === 'schedule' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-semibold">
                  {(['daily', 'weekly'] as const).map((range) => (
                    <button
                      key={range}
                      type="button"
                      onClick={() => setScheduleRange(range)}
                      className={`rounded-md px-3.5 py-1.5 capitalize cursor-pointer ${
                        scheduleRange === range ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {range} View
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={schedDeptFilter}
                    onChange={(e) => setSchedDeptFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="all">All Departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={schedDoctorFilter}
                    onChange={(e) => setSchedDoctorFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="all">All Doctors</option>
                    {orgDoctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={schedStatusFilter}
                    onChange={(e) => setSchedStatusFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="all">All Statuses</option>
                    <option value="booked">Booked</option>
                    <option value="checked_in">Checked In</option>
                    <option value="waiting">Waiting</option>
                    <option value="in_consultation">In Consultation</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="no_show">No-Show</option>
                  </select>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Date & Slot</th>
                        <th className="px-4 py-3 font-semibold">Token</th>
                        <th className="px-4 py-3 font-semibold">Patient</th>
                        <th className="px-4 py-3 font-semibold">Doctor</th>
                        <th className="px-4 py-3 font-semibold">Department</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredScheduleAppointments.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                            No scheduled appointments match the selected filters.
                          </td>
                        </tr>
                      ) : (
                        filteredScheduleAppointments.map((a) => (
                          <tr key={a.id}>
                            <td className="px-4 py-3 font-mono-tabular text-slate-700">
                              {a.date} · {a.scheduledSlot}
                            </td>
                            <td className="px-4 py-3 font-mono-tabular font-bold text-[#0F766E]">
                              {a.tokenNumber}
                            </td>
                            <td className="px-4 py-3 font-medium text-slate-900">
                              {a.patientLabel}
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              {getDoctorById(a.doctorId, doctors)?.name || a.doctorId}
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              {getDepartmentName(a.departmentId, departments)}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold capitalize ${STATUS_BADGE[a.status]}`}
                              >
                                {a.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 6. SETTINGS */}
          {activeTab === 'settings' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <form
                onSubmit={handleSaveOrgSettings}
                className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-[#0F766E]" />
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Facility Operating Settings
                  </h2>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Facility</label>
                  <input
                    type="text"
                    disabled
                    value={activeOrg?.name || ''}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Operating Hours
                  </label>
                  <input
                    type="text"
                    value={orgHours}
                    onChange={(e) => setOrgHours(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Reception Phone
                  </label>
                  <input
                    type="text"
                    value={orgPhone}
                    onChange={(e) => setOrgPhone(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                {settingsSaved && (
                  <p className="text-xs font-semibold text-[#0F766E]">{settingsSaved}</p>
                )}
                <button
                  type="submit"
                  className="rounded-xl bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  Save Facility Settings
                </button>
              </form>

              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Staff Session & Governance
                </h2>
                <p className="text-xs leading-relaxed text-slate-600">
                  Signed in as <span className="font-semibold text-slate-900">{profile.email}</span> ·
                  Active Demo Portal: <span className="font-semibold text-[#0F766E]">{ROLE_LABELS[profile.activeDemoRole]}</span>
                </p>
                <p className="text-xs leading-relaxed text-slate-600">
                  All staff modifications (check-in, call next, cancellations, reschedules, doctor duration updates) generate audit trail entries and synchronize immediately with patient Live Queue views.
                </p>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Staff Reschedule Modal */}
      {rescheduleAppt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Reschedule Token {rescheduleAppt.tokenNumber}
              </h3>
              <button type="button" onClick={() => setRescheduleAppt(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {STANDARD_SLOTS.map((slot) => {
                const taken =
                  slot === rescheduleAppt.scheduledSlot ||
                  bookedSlotIds.has(
                    buildSlotId(rescheduleAppt.doctorId, rescheduleAppt.date, slot)
                  );
                return (
                  <button
                    key={slot}
                    type="button"
                    disabled={taken}
                    onClick={() => setRescheduleSlot(slot)}
                    className={`rounded-lg border px-2 py-2 font-mono-tabular text-xs font-semibold ${
                      taken
                        ? 'cursor-not-allowed bg-slate-100 text-slate-400 line-through'
                        : rescheduleSlot === slot
                        ? 'border-[#0F766E] bg-teal-50 text-[#0F766E]'
                        : 'border-slate-200 hover:border-[#0F766E] cursor-pointer'
                    }`}
                  >
                    {slot}
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRescheduleAppt(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!rescheduleSlot || queueBusy}
                onClick={async () => {
                  setQueueBusy(true);
                  setQueueMsg(null);
                  try {
                    await rescheduleAppointmentAtomic(
                      rescheduleAppt,
                      rescheduleSlot,
                      profile.uid,
                      profile.activeDemoRole
                    );
                    setQueueMsg(
                      `Rescheduled token ${rescheduleAppt.tokenNumber} to ${rescheduleSlot}.`
                    );
                    setRescheduleAppt(null);
                    setRescheduleSlot('');
                  } catch (err) {
                    setQueueMsg(
                      err instanceof Error ? err.message : 'Unable to reschedule slot.'
                    );
                  } finally {
                    setQueueBusy(false);
                  }
                }}
                className="rounded-lg bg-[#0F766E] px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                Save Slot
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Doctor Schedule Modal */}
      {editingDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleSaveDoctorSchedule}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Edit {editingDoc.name}
              </h3>
              <button type="button" onClick={() => setEditingDoc(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Avg Consult (mins)
                </label>
                <input
                  type="number"
                  min={5}
                  max={90}
                  value={editDocMins}
                  onChange={(e) => setEditDocMins(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Fee (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={editDocFee}
                  onChange={(e) => setEditDocFee(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Start Time</label>
                <input
                  type="text"
                  value={editStartTime}
                  onChange={(e) => setEditStartTime(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">End Time</label>
                <input
                  type="text"
                  value={editEndTime}
                  onChange={(e) => setEditEndTime(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Availability</label>
              <select
                value={editDocAvail}
                onChange={(e) => setEditDocAvail(e.target.value as DoctorAvailabilityStatus)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="available">Available</option>
                <option value="in_consultation">In Consultation</option>
                <option value="on_break">On Break</option>
                <option value="delayed">Delayed</option>
                <option value="offline">Offline</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F766E] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                Save Schedule
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
