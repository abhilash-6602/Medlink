import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Building2,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Clock,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  PauseCircle,
  RefreshCw,
  Ticket,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  bookAppointmentAtomic,
  buildQueueId,
  buildSlotId,
  cancelAppointmentAtomic,
  computeLiveQueueMetrics,
  getDepartmentName,
  getDoctorById,
  getOrgById,
  markNotificationRead,
  rescheduleAppointmentAtomic,
  updateUserWorkspacePreferences,
  WAITING_TIME_DISCLAIMER,
} from '../lib/queueEngine';
import { STANDARD_SLOTS, TODAY_ISO } from '../data/syntheticDataset';
import {
  Appointment,
  AppointmentStatus,
  ConsultationMode,
  Department,
  Doctor,
  DoctorAvailabilityStatus,
  DoctorQueue,
  DoctorSchedule,
  NotificationItem,
  Organization,
  SupportedLanguage,
  UserProfile,
  UserRole,
} from '../types/medibridge';

export type PatientNavTab = 'dashboard' | 'book' | 'live_queue' | 'appointments' | 'profile';

interface PatientPortalProps {
  profile: UserProfile;
  organizations: Organization[];
  departments: Department[];
  doctors: Doctor[];
  schedules: DoctorSchedule[];
  queues: DoctorQueue[];
  appointments: Appointment[];
  bookedSlotIds: Set<string>;
  notifications: NotificationItem[];
  onSignOut: () => void;
  onOpenPublicDisplay: () => void;
  onOpenAssistant: () => void;
}

const STATUS_DISPLAY: Record<
  AppointmentStatus,
  { label: string; badgeClass: string; icon: React.ReactNode }
> = {
  booked: {
    label: 'Booked',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    icon: <CalendarCheck className="h-3.5 w-3.5" />,
  },
  rescheduled: {
    label: 'Rescheduled',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    icon: <RefreshCw className="h-3.5 w-3.5" />,
  },
  checked_in: {
    label: 'Checked In',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
  },
  waiting: {
    label: 'In Waiting Queue',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: <Clock className="h-3.5 w-3.5" />,
  },
  called: {
    label: 'Called Now',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    icon: <Bell className="h-3.5 w-3.5" />,
  },
  in_consultation: {
    label: 'In Consultation',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    icon: <Activity className="h-3.5 w-3.5" />,
  },
  completed: {
    label: 'Completed',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    icon: <XCircle className="h-3.5 w-3.5" />,
  },
  no_show: {
    label: 'No-Show',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    icon: <AlertCircle className="h-3.5 w-3.5" />,
  },
};

const DOCTOR_AVAILABILITY_DISPLAY: Record<
  DoctorAvailabilityStatus,
  { label: string; className: string }
> = {
  available: { label: 'Available', className: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  in_consultation: { label: 'In Consultation', className: 'text-sky-700 bg-sky-50 border-sky-200' },
  on_break: { label: 'On Break', className: 'text-amber-700 bg-amber-50 border-amber-200' },
  delayed: { label: 'Delayed', className: 'text-amber-800 bg-amber-50 border-amber-200' },
  offline: { label: 'Offline', className: 'text-slate-600 bg-slate-100 border-slate-200' },
};

function buildUpcomingDates(days = 7): string[] {
  const dates: string[] = [];
  const base = new Date();
  for (let i = 0; i < days; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

export const PatientPortal: React.FC<PatientPortalProps> = ({
  profile,
  organizations,
  departments,
  doctors,
  schedules,
  queues,
  appointments,
  bookedSlotIds,
  notifications,
  onSignOut,
  onOpenPublicDisplay,
  onOpenAssistant,
}) => {
  const [activeTab, setActiveTab] = useState<PatientNavTab>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>(
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  // Appointments owned by the signed-in patient
  const myAppointments = useMemo(() => {
    return appointments
      .filter((a) => a.patientId === profile.uid)
      .sort((a, b) => (b.date + b.scheduledSlot).localeCompare(a.date + a.scheduledSlot));
  }, [appointments, profile.uid]);

  const activeAppointments = useMemo(
    () =>
      myAppointments.filter((a) =>
        ['booked', 'rescheduled', 'checked_in', 'waiting', 'called', 'in_consultation'].includes(
          a.status
        )
      ),
    [myAppointments]
  );

  const primaryActiveAppointment = activeAppointments[0];
  const recentClosedAppointment = useMemo(
    () =>
      myAppointments.find((a) => ['completed', 'cancelled', 'no_show'].includes(a.status)),
    [myAppointments]
  );

  useEffect(() => {
    setLastUpdatedLabel(
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    );
  }, [queues, appointments]);

  // ---------------------------------------------------------------------------
  // 7-Step Guided Booking Wizard State
  // ---------------------------------------------------------------------------
  const [wizardStep, setWizardStep] = useState<number>(1);
  const [orgFilter, setOrgFilter] = useState<'all' | 'hospital' | 'clinic'>('all');
  const [selectedOrgId, setSelectedOrgId] = useState<string>(organizations[0]?.id || '');
  const [selectedDeptId, setSelectedDeptId] = useState<string>('');
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(TODAY_ISO);
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [consultMode, setConsultMode] = useState<ConsultationMode>('in_person');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [confirmedAppt, setConfirmedAppt] = useState<Appointment | null>(null);

  const dateChoices = useMemo(() => buildUpcomingDates(7), []);

  const filteredOrgs = useMemo(
    () =>
      organizations.filter(
        (o) => orgFilter === 'all' || o.orgType === orgFilter
      ),
    [organizations, orgFilter]
  );

  const selectedOrg = useMemo(
    () => getOrgById(selectedOrgId, organizations),
    [selectedOrgId, organizations]
  );

  const orgDepartments = useMemo(() => {
    if (!selectedOrg) return [];
    const docDeptIds = new Set(
      doctors.filter((d) => d.organizationId === selectedOrg.id).map((d) => d.departmentId)
    );
    const orgSpecificDeptIds = departments
      .filter((d) => d.organizationId === selectedOrg.id && d.active)
      .map((d) => d.id);
    const allIds = new Set([
      ...selectedOrg.departments,
      ...orgSpecificDeptIds,
      ...Array.from(docDeptIds),
    ]);
    return Array.from(allIds).map((id) => ({
      id,
      name: getDepartmentName(id, departments),
      description:
        departments.find((d) => d.id === id)?.description ||
        'Outpatient specialist consultation department.',
    }));
  }, [selectedOrg, doctors, departments]);

  const deptDoctors = useMemo(
    () =>
      doctors.filter(
        (d) =>
          d.organizationId === selectedOrgId &&
          (!selectedDeptId || d.departmentId === selectedDeptId)
      ),
    [doctors, selectedOrgId, selectedDeptId]
  );

  const selectedDoctor = useMemo(
    () => getDoctorById(selectedDoctorId, doctors),
    [selectedDoctorId, doctors]
  );

  const doctorSlots = useMemo(() => {
    if (!selectedDoctor) return STANDARD_SLOTS;
    const sched = schedules.find((s) => s.doctorId === selectedDoctor.id);
    return sched?.slots?.length ? sched.slots : selectedDoctor.availableSlots || STANDARD_SLOTS;
  }, [selectedDoctor, schedules]);

  const handleConfirmBooking = async () => {
    if (!selectedOrg || !selectedDoctor || !selectedSlot) return;
    setBookingError(null);
    setBookingBusy(true);
    try {
      const created = await bookAppointmentAtomic({
        patientId: profile.uid,
        patientLabel: profile.displayName || profile.email,
        doctor: selectedDoctor,
        organization: selectedOrg,
        date: selectedDate,
        scheduledSlot: selectedSlot,
        consultationMode: consultMode,
        isWalkIn: false,
        actorId: profile.uid,
        actorRole: 'patient',
      });
      setConfirmedAppt(created);
      setWizardStep(7);
    } catch (err) {
      setBookingError(
        err instanceof Error ? err.message : 'Unable to complete booking. Please try another slot.'
      );
    } finally {
      setBookingBusy(false);
    }
  };

  const resetBookingWizard = () => {
    setWizardStep(1);
    setSelectedDeptId('');
    setSelectedDoctorId('');
    setSelectedSlot('');
    setConfirmedAppt(null);
    setBookingError(null);
  };

  // ---------------------------------------------------------------------------
  // Live Queue State
  // ---------------------------------------------------------------------------
  const [trackedAppointmentId, setTrackedAppointmentId] = useState<string>('');
  const trackedAppointment = useMemo(() => {
    if (trackedAppointmentId) {
      const found = myAppointments.find((a) => a.id === trackedAppointmentId);
      if (found) return found;
    }
    return primaryActiveAppointment || null;
  }, [trackedAppointmentId, myAppointments, primaryActiveAppointment]);

  // ---------------------------------------------------------------------------
  // My Appointments Filter & Reschedule / Cancel Actions
  // ---------------------------------------------------------------------------
  const [apptFilterTab, setApptFilterTab] = useState<
    'upcoming' | 'active' | 'completed' | 'cancelled'
  >('upcoming');
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [rescheduleNewSlot, setRescheduleNewSlot] = useState<string>('');
  const [actionBusy, setActionBusy] = useState(false);
  const [apptFeedback, setApptFeedback] = useState<string | null>(null);

  const filteredAppointments = useMemo(() => {
    return myAppointments.filter((a) => {
      if (apptFilterTab === 'upcoming') {
        return a.status === 'booked' || a.status === 'rescheduled';
      }
      if (apptFilterTab === 'active') {
        return ['checked_in', 'waiting', 'called', 'in_consultation'].includes(a.status);
      }
      if (apptFilterTab === 'completed') {
        return a.status === 'completed';
      }
      return a.status === 'cancelled' || a.status === 'no_show';
    });
  }, [myAppointments, apptFilterTab]);

  const handleConfirmCancel = async (appt: Appointment) => {
    setActionBusy(true);
    setApptFeedback(null);
    try {
      await cancelAppointmentAtomic(appt, profile.uid, 'patient');
      setCancelTargetId(null);
      setApptFeedback(`Appointment ${appt.tokenNumber} was cancelled and the slot was released.`);
    } catch (err) {
      setApptFeedback(err instanceof Error ? err.message : 'Unable to cancel appointment.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTarget || !rescheduleNewSlot) return;
    setActionBusy(true);
    setApptFeedback(null);
    try {
      await rescheduleAppointmentAtomic(
        rescheduleTarget,
        rescheduleNewSlot,
        profile.uid,
        'patient'
      );
      setApptFeedback(
        `Token ${rescheduleTarget.tokenNumber} rescheduled to ${rescheduleNewSlot}.`
      );
      setRescheduleTarget(null);
      setRescheduleNewSlot('');
    } catch (err) {
      setApptFeedback(err instanceof Error ? err.message : 'Unable to reschedule slot.');
    } finally {
      setActionBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Profile Settings State
  // ---------------------------------------------------------------------------
  const [editName, setEditName] = useState(profile.displayName);
  const [editLang, setEditLang] = useState<SupportedLanguage>(profile.preferredLanguage);
  const [editNotifs, setEditNotifs] = useState(profile.notificationsEnabled);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setEditName(profile.displayName);
    setEditLang(profile.preferredLanguage);
    setEditNotifs(profile.notificationsEnabled);
    setProfileSavedMsg(null);
  }, [profile.uid, profile.displayName, profile.preferredLanguage, profile.notificationsEnabled]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSavedMsg(null);
    try {
      await updateUserWorkspacePreferences(profile.uid, {
        displayName: editName.trim() || profile.displayName,
        preferredLanguage: editLang,
        notificationsEnabled: editNotifs,
      });
      setProfileSavedMsg('Preferences saved.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSwitchDemoRole = async (nextRole: UserRole) => {
    await updateUserWorkspacePreferences(profile.uid, {
      activeDemoRole: nextRole,
    });
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const navItems: Array<{ id: PatientNavTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'book', label: 'Book Appointment', icon: <CalendarCheck className="h-4 w-4" /> },
    { id: 'live_queue', label: 'Live Queue', icon: <Ticket className="h-4 w-4" /> },
    { id: 'appointments', label: 'My Appointments', icon: <Calendar className="h-4 w-4" /> },
    { id: 'profile', label: 'Profile', icon: <User className="h-4 w-4" /> },
  ];

  const renderPrimaryQueueSummary = (appt: Appointment) => {
    const queue = queues.find((q) => q.id === buildQueueId(appt.doctorId, appt.date));
    const metrics = computeLiveQueueMetrics(appt, queue);
    const doc = getDoctorById(appt.doctorId, doctors);
    const org = getOrgById(appt.organizationId, organizations);
    const statusMeta = STATUS_DISPLAY[appt.status];

    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#0F766E]">
              Active Visit & Digital Token
            </p>
            <h2 className="mt-1 font-display text-xl font-bold text-slate-900">
              {doc?.name || appt.doctorId}
            </h2>
            <p className="text-sm text-slate-600">
              {org?.name || appt.organizationId} · {getDepartmentName(appt.departmentId, departments)}
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold ${statusMeta.badgeClass}`}
          >
            {statusMeta.icon}
            <span>{statusMeta.label}</span>
          </span>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
            <p className="text-xs text-slate-500">Your Token</p>
            <p className="mt-1 font-mono-tabular text-lg font-bold text-slate-900">
              {appt.tokenNumber}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
            <p className="text-xs text-slate-500">Currently Serving</p>
            <p className="mt-1 font-mono-tabular text-lg font-bold text-[#0F766E]">
              {metrics.currentServingToken}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
            <p className="text-xs text-slate-500">Patients Ahead</p>
            <p className="mt-1 font-mono-tabular text-lg font-bold text-slate-900">
              {metrics.patientsAhead}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
            <p className="text-xs text-slate-500">Estimated Wait</p>
            <p className="mt-1 font-mono-tabular text-lg font-bold text-slate-900">
              {metrics.estimatedRangeText}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-600">
          <div>
            <span>Scheduled: {appt.date} at {appt.scheduledSlot}</span>
            <span className="mx-2">·</span>
            <span>{metrics.recommendedArrivalWindow}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setTrackedAppointmentId(appt.id);
              setActiveTab('live_queue');
            }}
            className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E] hover:underline cursor-pointer"
          >
            <span>Open Live Queue Tracker</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col lg:flex-row">
      {/* Persistent Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E] text-white">
            <Activity className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-slate-900 truncate">MedLink</p>
            <p className="text-[11px] text-slate-500">
              {profile.isDemoSession ? 'Patient Portal · Demo' : 'Patient Portal'}
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Patient portal navigation">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-50 text-[#0F766E] font-semibold'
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
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 flex w-64 flex-col bg-white border-r border-slate-200">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <span className="font-display font-bold text-slate-900">MedLink</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="rounded-lg p-1.5 text-slate-500"
              >
                <X className="h-5 w-5" />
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
                    activeTab === item.id
                      ? 'bg-teal-50 text-[#0F766E] font-semibold'
                      : 'text-slate-600'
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
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenPublicDisplay();
                }}
                className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700"
              >
                <Monitor className="h-4 w-4 text-[#0F766E]" />
                <span>Public Queue Display</span>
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
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="font-display text-base font-bold text-slate-900 sm:text-lg">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenAssistant}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5 text-[#0F766E]" />
              <span className="hidden sm:inline">AI Help</span>
            </button>

            {/* Notifications Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="ml-1 font-mono-tabular text-[11px] font-bold text-[#0F766E]">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-lg z-40">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-semibold text-slate-900">Notifications</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-400 hover:text-slate-600"
                    >
                      Close
                    </button>
                  </div>
                  <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-500">
                        No queue notifications yet.
                      </p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => markNotificationRead(n.id)}
                          className={`w-full rounded-lg border p-2.5 text-left text-xs transition-colors cursor-pointer ${
                            n.read
                              ? 'border-slate-100 bg-slate-50 text-slate-600'
                              : 'border-teal-200 bg-teal-50/50 text-slate-900'
                          }`}
                        >
                          <p className="font-semibold">{n.title}</p>
                          <p className="mt-0.5 text-[11px] leading-snug">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
          {/* 1. DASHBOARD */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-bold text-slate-900">
                    Welcome back, {profile.displayName}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Manage your outpatient appointments and follow real-time queue progress.
                  </p>
                </div>
                {primaryActiveAppointment && (
                  <button
                    type="button"
                    onClick={() => {
                      resetBookingWizard();
                      setActiveTab('book');
                    }}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0D655E] cursor-pointer"
                  >
                    <CalendarCheck className="h-4 w-4" />
                    <span>Book Appointment</span>
                  </button>
                )}
              </div>

              {primaryActiveAppointment ? (
                renderPrimaryQueueSummary(primaryActiveAppointment)
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-6">
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    No Active Appointment Scheduled
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Book an outpatient slot at a registered hospital or clinic to receive a live digital queue token.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      resetBookingWizard();
                      setActiveTab('book');
                    }}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0D655E] cursor-pointer"
                  >
                    <span>Start Guided Booking</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Recent Appointment Summary & Quick Links */}
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Recent Appointment Summary
                  </h3>
                  {recentClosedAppointment ? (
                    <div className="space-y-1 text-sm text-slate-600">
                      <p className="font-semibold text-slate-900">
                        {getDoctorById(recentClosedAppointment.doctorId, doctors)?.name ||
                          recentClosedAppointment.doctorId}
                      </p>
                      <p>
                        {getOrgById(recentClosedAppointment.organizationId, organizations)?.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        Token <span className="font-mono-tabular font-semibold">{recentClosedAppointment.tokenNumber}</span> ·{' '}
                        {recentClosedAppointment.date} · {STATUS_DISPLAY[recentClosedAppointment.status].label}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">
                      Completed and cancelled visits will appear here.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('appointments')}
                    className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    View all appointments
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Wait-Time Estimate Policy
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600">
                    {WAITING_TIME_DISCLAIMER}
                  </p>
                  <p className="text-xs text-slate-500">
                    Last synchronized: <span className="font-mono-tabular">{lastUpdatedLabel}</span>
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* 2. BOOK APPOINTMENT (7-STEP GUIDED WIZARD) */}
          {activeTab === 'book' && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
              {/* Stepper Header */}
              <div className="border-b border-slate-200 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono-tabular text-xs font-bold text-[#0F766E]">
                      STEP {wizardStep} OF 7
                    </p>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      {wizardStep === 1 && 'Select Hospital or Clinic'}
                      {wizardStep === 2 && 'Select Department'}
                      {wizardStep === 3 && 'Select Doctor'}
                      {wizardStep === 4 && 'Select Appointment Date'}
                      {wizardStep === 5 && 'Select Available Time Slot'}
                      {wizardStep === 6 && 'Review Details & Consultation Fee'}
                      {wizardStep === 7 && 'Digital Token Confirmed'}
                    </h2>
                  </div>
                  {wizardStep > 1 && wizardStep < 7 && (
                    <button
                      type="button"
                      onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Back</span>
                    </button>
                  )}
                </div>

                {/* Progress Bar */}
                <div className="mt-4 grid grid-cols-7 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((step) => (
                    <div
                      key={step}
                      className={`h-1.5 rounded-full ${
                        step <= wizardStep ? 'bg-[#0F766E]' : 'bg-slate-200'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {bookingError && (
                <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{bookingError}</span>
                </div>
              )}

              {/* Step 1: Select Hospital / Clinic */}
              {wizardStep === 1 && (
                <div className="space-y-4">
                  <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-semibold">
                    {(['all', 'hospital', 'clinic'] as const).map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setOrgFilter(type)}
                        className={`rounded-md px-3 py-1.5 capitalize cursor-pointer ${
                          orgFilter === type
                            ? 'bg-white text-[#0F766E] shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {type === 'all' ? 'All Facilities' : `${type}s`}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {filteredOrgs.map((org) => (
                      <button
                        key={org.id}
                        type="button"
                        onClick={() => {
                          setSelectedOrgId(org.id);
                          setSelectedDeptId('');
                          setSelectedDoctorId('');
                          setWizardStep(2);
                        }}
                        className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                          selectedOrgId === org.id
                            ? 'border-[#0F766E] bg-teal-50/40'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-display text-base font-semibold text-slate-900">
                            {org.name}
                          </h3>
                          <Building2 className="h-4 w-4 shrink-0 text-[#0F766E]" />
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          {org.orgType === 'hospital' ? 'Hospital' : 'Independent Clinic'} · {org.locality}, {org.city}
                        </p>
                        <p className="mt-2 text-xs text-slate-500">
                          Hours: {org.operatingHours}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Step 2: Select Department */}
              {wizardStep === 2 && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {orgDepartments.map((dept) => (
                    <button
                      key={dept.id}
                      type="button"
                      onClick={() => {
                        setSelectedDeptId(dept.id);
                        setSelectedDoctorId('');
                        setWizardStep(3);
                      }}
                      className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-[#0F766E] hover:bg-teal-50/30 transition-colors cursor-pointer"
                    >
                      <p className="font-display text-base font-semibold text-slate-900">
                        {dept.name}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        {dept.description}
                      </p>
                    </button>
                  ))}
                </div>
              )}

              {/* Step 3: Select Doctor */}
              {wizardStep === 3 && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {deptDoctors.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      No doctors currently mapped to this department at {selectedOrg?.name}. Please choose another department.
                    </p>
                  ) : (
                    deptDoctors.map((doc) => {
                      const avail = DOCTOR_AVAILABILITY_DISPLAY[doc.availabilityStatus];
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => {
                            setSelectedDoctorId(doc.id);
                            setSelectedSlot('');
                            setWizardStep(4);
                          }}
                          className="rounded-xl border border-slate-200 bg-white p-5 text-left hover:border-[#0F766E] hover:bg-teal-50/30 transition-colors cursor-pointer space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="font-display text-base font-semibold text-slate-900">
                                {doc.name}
                              </h3>
                              <p className="text-xs text-slate-500">{doc.qualifications}</p>
                            </div>
                            <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${avail.className}`}>
                              {avail.label}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            {doc.specialization} · {doc.experienceYears} yrs experience · {doc.avgConsultationMinutes} min avg consult
                          </p>
                          <p className="font-mono-tabular text-sm font-bold text-[#0F766E]">
                            Consultation Fee: ₹{doc.consultationFee}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {/* Step 4: Select Date */}
              {wizardStep === 4 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                    {dateChoices.map((d) => {
                      const label = new Date(`${d}T00:00:00`).toLocaleDateString([], {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                      });
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            setSelectedDate(d);
                            setSelectedSlot('');
                            setWizardStep(5);
                          }}
                          className={`rounded-xl border p-3 text-center transition-colors cursor-pointer ${
                            selectedDate === d
                              ? 'border-[#0F766E] bg-teal-50 text-[#0F766E] font-semibold'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <p className="text-xs">{label}</p>
                          <p className="mt-1 font-mono-tabular text-[11px] text-slate-500">{d}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Step 5: Select Time Slot */}
              {wizardStep === 5 && selectedDoctor && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="text-xs font-semibold text-slate-700">Consultation Mode:</span>
                    <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-semibold">
                      {(['in_person', 'video'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setConsultMode(mode)}
                          className={`rounded-md px-3 py-1.5 cursor-pointer ${
                            consultMode === mode
                              ? 'bg-white text-[#0F766E] shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          {mode === 'in_person' ? 'In-Person Visit' : 'Video Consultation'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6">
                    {doctorSlots.map((slot) => {
                      const slotId = buildSlotId(selectedDoctor.id, selectedDate, slot);
                      const isBooked = bookedSlotIds.has(slotId);
                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={isBooked}
                          onClick={() => {
                            setSelectedSlot(slot);
                            setWizardStep(6);
                          }}
                          className={`rounded-xl border px-3 py-2.5 text-center text-xs font-semibold transition-colors ${
                            isBooked
                              ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through'
                              : 'cursor-pointer border-slate-200 bg-white text-slate-800 hover:border-[#0F766E] hover:bg-teal-50/40'
                          }`}
                        >
                          <span className="font-mono-tabular block">{slot}</span>
                          <span className="mt-0.5 block text-[10px] font-normal">
                            {isBooked ? 'Booked' : 'Available'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Step 6: Review Details & Charges */}
              {wizardStep === 6 && selectedOrg && selectedDoctor && (
                <div className="space-y-5">
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5 grid grid-cols-1 gap-4 sm:grid-cols-2 text-sm">
                    <div>
                      <p className="text-xs text-slate-500">Hospital / Clinic</p>
                      <p className="font-semibold text-slate-900">{selectedOrg.name}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Department & Doctor</p>
                      <p className="font-semibold text-slate-900">
                        {selectedDoctor.name} · {getDepartmentName(selectedDoctor.departmentId, departments)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Date & Time Slot</p>
                      <p className="font-mono-tabular font-semibold text-slate-900">
                        {selectedDate} · {selectedSlot}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Mode & Consultation Fee</p>
                      <p className="font-mono-tabular font-semibold text-[#0F766E]">
                        {consultMode === 'in_person' ? 'In-Person' : 'Video'} · ₹{selectedDoctor.consultationFee}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-slate-500">{WAITING_TIME_DISCLAIMER}</p>

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      disabled={bookingBusy}
                      onClick={handleConfirmBooking}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0D655E] disabled:opacity-60 cursor-pointer"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{bookingBusy ? 'Confirming & Generating Token...' : 'Confirm Booking & Generate Token'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Step 7: Token Confirmation */}
              {wizardStep === 7 && confirmedAppt && (
                <div className="space-y-5">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-6 space-y-4">
                    <div className="flex items-center gap-2 text-emerald-800">
                      <CheckCircle2 className="h-5 w-5" />
                      <span className="font-display text-lg font-bold">
                        Appointment Booked & Digital Token Issued
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                      <div>
                        <p className="text-xs text-slate-500">Token Number</p>
                        <p className="font-mono-tabular text-xl font-bold text-slate-900">
                          {confirmedAppt.tokenNumber}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Queue Position</p>
                        <p className="font-mono-tabular text-xl font-bold text-slate-900">
                          #{confirmedAppt.queuePosition}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Est. Waiting Time</p>
                        <p className="font-mono-tabular text-xl font-bold text-[#0F766E]">
                          ~{confirmedAppt.estimatedWaitMinutes} mins
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Scheduled Slot</p>
                        <p className="font-mono-tabular text-sm font-semibold text-slate-900 mt-1">
                          {confirmedAppt.scheduledSlot}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600">{WAITING_TIME_DISCLAIMER}</p>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setTrackedAppointmentId(confirmedAppt.id);
                        setActiveTab('live_queue');
                      }}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0D655E] cursor-pointer"
                    >
                      <Ticket className="h-4 w-4" />
                      <span>Track Live Queue</span>
                    </button>
                    <button
                      type="button"
                      onClick={resetBookingWizard}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <span>Book Another Appointment</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. LIVE QUEUE */}
          {activeTab === 'live_queue' && (
            <div className="space-y-6">
              {myAppointments.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                  <label htmlFor="track-appt-select" className="text-xs font-semibold text-slate-700">
                    Tracking Appointment:
                  </label>
                  <select
                    id="track-appt-select"
                    value={trackedAppointment?.id || ''}
                    onChange={(e) => setTrackedAppointmentId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900"
                  >
                    {myAppointments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.tokenNumber} — {getDoctorById(a.doctorId, doctors)?.name} ({a.date} · {a.scheduledSlot})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {trackedAppointment ? (
                (() => {
                  const queue = queues.find(
                    (q) => q.id === buildQueueId(trackedAppointment.doctorId, trackedAppointment.date)
                  );
                  const metrics = computeLiveQueueMetrics(trackedAppointment, queue);
                  const doc = getDoctorById(trackedAppointment.doctorId, doctors);
                  const org = getOrgById(trackedAppointment.organizationId, organizations);
                  const statusMeta = STATUS_DISPLAY[trackedAppointment.status];
                  const docAvail = doc
                    ? DOCTOR_AVAILABILITY_DISPLAY[doc.availabilityStatus]
                    : DOCTOR_AVAILABILITY_DISPLAY.available;

                  return (
                    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
                      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-[#0F766E]">
                            Real-Time Queue Tracker
                          </p>
                          <h2 className="mt-1 font-display text-2xl font-bold text-slate-900">
                            {doc?.name || trackedAppointment.doctorId}
                          </h2>
                          <p className="text-sm text-slate-600">
                            {org?.name} · {getDepartmentName(trackedAppointment.departmentId, departments)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.icon}
                            <span>{statusMeta.label}</span>
                          </span>
                          <span
                            className={`inline-flex items-center rounded-lg border px-3 py-1 text-xs font-semibold ${docAvail.className}`}
                          >
                            Doctor: {docAvail.label}
                          </span>
                        </div>
                      </div>

                      {metrics.isPaused && (
                        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                          <PauseCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                          <div>
                            <p className="font-semibold">Queue Temporarily Paused</p>
                            <p className="text-xs mt-0.5">
                              {queue?.breakNote || 'Scheduled doctor break. Estimates include delay buffer.'}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                        <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                          <p className="text-xs text-slate-500">Your Token</p>
                          <p className="mt-1 font-mono-tabular text-xl font-bold text-slate-900">
                            {trackedAppointment.tokenNumber}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                          <p className="text-xs text-slate-500">Currently Serving</p>
                          <p className="mt-1 font-mono-tabular text-xl font-bold text-[#0F766E]">
                            {metrics.currentServingToken}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                          <p className="text-xs text-slate-500">Queue Position</p>
                          <p className="mt-1 font-mono-tabular text-xl font-bold text-slate-900">
                            {metrics.queuePosition > 0 ? `#${metrics.queuePosition}` : '—'}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                          <p className="text-xs text-slate-500">Patients Ahead</p>
                          <p className="mt-1 font-mono-tabular text-xl font-bold text-slate-900">
                            {metrics.patientsAhead}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 col-span-2 sm:col-span-1">
                          <p className="text-xs text-slate-500">Est. Waiting Range</p>
                          <p className="mt-1 font-mono-tabular text-lg font-bold text-slate-900">
                            {metrics.estimatedRangeText}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3 text-xs">
                        <div>
                          <span className="text-slate-500 block">Estimated Consult Time</span>
                          <span className="font-mono-tabular font-semibold text-slate-900">
                            {metrics.estimatedConsultTime}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Recommended Arrival</span>
                          <span className="font-semibold text-slate-900">
                            {metrics.recommendedArrivalWindow}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Last Updated</span>
                          <span className="font-mono-tabular font-semibold text-slate-900">
                            {lastUpdatedLabel}
                          </span>
                        </div>
                      </div>

                      <p className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs text-slate-600">
                        {WAITING_TIME_DISCLAIMER}
                      </p>
                    </div>
                  );
                })()
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Live Queue Tracking
                  </h2>
                  <p className="text-sm text-slate-600">
                    You do not have an active appointment yet. Book an appointment to track your personal digital token in real time, or view active clinic queues below.
                  </p>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {queues.slice(0, 4).map((q) => {
                      const doc = getDoctorById(q.doctorId, doctors);
                      const org = getOrgById(q.organizationId, organizations);
                      return (
                        <div key={q.id} className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="font-semibold text-sm text-slate-900">{doc?.name || q.doctorId}</p>
                            <span className="text-xs font-semibold text-[#0F766E]">
                              {q.status === 'paused' ? 'Paused' : 'Active'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            {org?.name} · {getDepartmentName(q.departmentId, departments)}
                          </p>
                          <p className="text-xs text-slate-700 font-mono-tabular">
                            Serving: {q.currentServingToken || '—'} · Waiting: {q.waitingTokens.length}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 4. MY APPOINTMENTS */}
          {activeTab === 'appointments' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-xl bg-slate-200/70 p-1 text-xs font-semibold">
                  {(
                    [
                      { id: 'upcoming', label: 'Upcoming' },
                      { id: 'active', label: 'Active' },
                      { id: 'completed', label: 'Completed' },
                      { id: 'cancelled', label: 'Cancelled' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setApptFilterTab(tab.id)}
                      className={`rounded-lg px-3.5 py-1.5 cursor-pointer transition-colors ${
                        apptFilterTab === tab.id
                          ? 'bg-white text-[#0F766E] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    resetBookingWizard();
                    setActiveTab('book');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0D655E] cursor-pointer"
                >
                  <CalendarCheck className="h-3.5 w-3.5" />
                  <span>New Booking</span>
                </button>
              </div>

              {apptFeedback && (
                <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs font-medium text-teal-900">
                  {apptFeedback}
                </div>
              )}

              {filteredAppointments.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  No {apptFilterTab} appointments found.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredAppointments.map((appt) => {
                    const doc = getDoctorById(appt.doctorId, doctors);
                    const org = getOrgById(appt.organizationId, organizations);
                    const statusMeta = STATUS_DISPLAY[appt.status];
                    const canModify =
                      appt.status === 'booked' ||
                      appt.status === 'rescheduled' ||
                      appt.status === 'checked_in' ||
                      appt.status === 'waiting';

                    return (
                      <div
                        key={appt.id}
                        className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-tabular text-sm font-bold text-[#0F766E]">
                                {appt.tokenNumber}
                              </span>
                              <span className="text-slate-300">·</span>
                              <h3 className="font-display text-base font-semibold text-slate-900">
                                {doc?.name || appt.doctorId}
                              </h3>
                            </div>
                            <p className="mt-1 text-xs text-slate-600">
                              {org?.name} · {getDepartmentName(appt.departmentId, departments)}
                            </p>
                            <p className="mt-1 font-mono-tabular text-xs text-slate-500">
                              {appt.date} at {appt.scheduledSlot} · Fee ₹{appt.consultationFee}
                            </p>
                          </div>

                          <span
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.icon}
                            <span>{statusMeta.label}</span>
                          </span>
                        </div>

                        {canModify && (
                          <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-3">
                            <button
                              type="button"
                              onClick={() => {
                                setTrackedAppointmentId(appt.id);
                                setActiveTab('live_queue');
                              }}
                              className="rounded-lg bg-teal-50 px-3 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-teal-100 cursor-pointer"
                            >
                              Track Live
                            </button>

                            {(appt.status === 'booked' || appt.status === 'rescheduled') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRescheduleTarget(appt);
                                  setRescheduleNewSlot('');
                                }}
                                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Reschedule
                              </button>
                            )}

                            {cancelTargetId === appt.id ? (
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-rose-700 font-medium">
                                  Confirm cancel?
                                </span>
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => handleConfirmCancel(appt)}
                                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
                                >
                                  Yes, Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCancelTargetId(null)}
                                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 cursor-pointer"
                                >
                                  Keep
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setCancelTargetId(appt.id)}
                                className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                Cancel Appointment
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Reschedule Modal */}
              {rescheduleTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
                  <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-lg font-bold text-slate-900">
                        Reschedule Token {rescheduleTarget.tokenNumber}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setRescheduleTarget(null)}
                        className="text-slate-400 hover:text-slate-600"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    </div>
                    <p className="text-xs text-slate-600">
                      Choose an open time slot on {rescheduleTarget.date}. Your digital token number remains unchanged.
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        schedules.find((s) => s.doctorId === rescheduleTarget.doctorId)?.slots ||
                        STANDARD_SLOTS
                      ).map((slot) => {
                        const taken =
                          slot === rescheduleTarget.scheduledSlot ||
                          bookedSlotIds.has(
                            buildSlotId(rescheduleTarget.doctorId, rescheduleTarget.date, slot)
                          );
                        return (
                          <button
                            key={slot}
                            type="button"
                            disabled={taken}
                            onClick={() => setRescheduleNewSlot(slot)}
                            className={`rounded-lg border px-2 py-2 font-mono-tabular text-xs font-semibold ${
                              taken
                                ? 'cursor-not-allowed bg-slate-100 text-slate-400 line-through'
                                : rescheduleNewSlot === slot
                                ? 'border-[#0F766E] bg-teal-50 text-[#0F766E]'
                                : 'border-slate-200 hover:border-[#0F766E] cursor-pointer'
                            }`}
                          >
                            {slot}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setRescheduleTarget(null)}
                        className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!rescheduleNewSlot || actionBusy}
                        onClick={handleConfirmReschedule}
                        className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                      >
                        {actionBusy ? 'Saving...' : 'Confirm Reschedule'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. PROFILE (MINIMAL SETTINGS) */}
          {activeTab === 'profile' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <form
                onSubmit={handleSaveProfile}
                className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
              >
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Patient Profile & Preferences
                </h2>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Display Name</label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Account Email</label>
                  <input
                    type="email"
                    disabled
                    value={profile.email}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Preferred Assistant Language
                  </label>
                  <select
                    value={editLang}
                    onChange={(e) => setEditLang(e.target.value as SupportedLanguage)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="en">English</option>
                    <option value="te">Telugu (తెలుగు)</option>
                    <option value="hi">Hindi (हिन्दी)</option>
                  </select>
                </div>
                <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editNotifs}
                    onChange={(e) => setEditNotifs(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0F766E]"
                  />
                  <span>Receive in-app queue and token notifications</span>
                </label>

                {profileSavedMsg && (
                  <p className="text-xs font-semibold text-[#0F766E]">{profileSavedMsg}</p>
                )}

                <button
                  type="submit"
                  disabled={savingProfile}
                  className="rounded-xl bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0D655E] cursor-pointer"
                >
                  {savingProfile ? 'Saving...' : 'Save Settings'}
                </button>
              </form>

              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Account Security & Demo Workspace
                </h2>
                <p className="text-xs leading-relaxed text-slate-600">
                  Authenticated via centralized Firebase Identity. Public registration strictly limits accounts to the patient role. For hackathon evaluation, you may switch into the synthetic staff workspace below.
                </p>
                <div className="space-y-2 pt-2">
                  <p className="text-xs font-semibold text-slate-700">Switch Demo Portal View</p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { role: 'receptionist', label: 'Receptionist Staff Portal' },
                        { role: 'doctor', label: 'Doctor Staff Portal' },
                        { role: 'hospital_admin', label: 'Hospital Admin Portal' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.role}
                        type="button"
                        onClick={() => handleSwitchDemoRole(item.role)}
                        className="rounded-lg border border-slate-300 bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-[#0F766E] cursor-pointer"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
