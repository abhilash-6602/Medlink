import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Lock,
  Menu,
  Monitor,
  ShieldCheck,
  Ticket,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { WAITING_TIME_DISCLAIMER } from '../lib/queueEngine';
import heroAtriumImg from '../assets/images/hero_hospital_atrium_1797403299537.jpg';
import consultRoomImg from '../assets/images/clinic_consultation_room_1797403300605.jpg';

export type AuthEntryIntent = 'patient_login' | 'patient_register' | 'staff_login';

interface PublicLandingPageProps {
  onOpenAuth: (intent: AuthEntryIntent) => void;
  onOpenPublicDisplay: () => void;
}

export const PublicLandingPage: React.FC<PublicLandingPageProps> = ({
  onOpenAuth,
  onOpenPublicDisplay,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Strict 3-Zone Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Brand */}
          <a
            href="#home"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus:outline-none"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F766E] text-white">
              <Activity className="h-5 w-5" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              MedLink
            </span>
          </a>

          {/* Zone 2: Navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a href="#home" className="whitespace-nowrap shrink-0 hover:text-[#0F766E] transition-colors">
              Home
            </a>
            <a href="#how-it-works" className="whitespace-nowrap shrink-0 hover:text-[#0F766E] transition-colors">
              How It Works
            </a>
            <a href="#features" className="whitespace-nowrap shrink-0 hover:text-[#0F766E] transition-colors">
              Features
            </a>
            <a href="#about" className="whitespace-nowrap shrink-0 hover:text-[#0F766E] transition-colors">
              About
            </a>
          </nav>

          {/* Zone 3: Login Action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAuth('patient_login')}
              className="hidden sm:inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0D655E] transition-colors cursor-pointer"
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex md:hidden items-center justify-center rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-4 md:hidden">
            <div className="flex flex-col gap-3 text-sm font-medium text-slate-700">
              <a href="#home" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#0F766E]">
                Home
              </a>
              <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#0F766E]">
                How It Works
              </a>
              <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#0F766E]">
                Features
              </a>
              <a href="#about" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#0F766E]">
                About
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('patient_login');
                }}
                className="mt-1 inline-flex items-center justify-center rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white"
              >
                Login
              </button>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* Hero Section */}
        <section id="home" className="border-b border-slate-200 bg-white">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-16">
            <div className="lg:col-span-7 space-y-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
                Intelligent Hospital Appointment & Queue Management
              </p>
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.12]">
                Healthcare Appointments. Smarter Queues. Less Waiting.
              </h1>
              <p className="max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
                Book your appointments, receive digital queue tokens and track your hospital visit in real time with MedLink.
              </p>

              {/* Two Distinct Entry Actions */}
              <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
                {/* For Patients */}
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <UserCheck className="h-4 w-4 text-[#0F766E]" />
                    <span>For Patients</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Book outpatient slots, receive instant digital tokens, and monitor estimated waiting times.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenAuth('patient_login')}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F766E] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#0D655E] transition-colors cursor-pointer"
                    >
                      Patient Login
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAuth('patient_register')}
                      className="inline-flex flex-1 items-center justify-center whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      Patient Registration
                    </button>
                  </div>
                </div>

                {/* For Healthcare Staff */}
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Building2 className="h-4 w-4 text-[#0F766E]" />
                    <span>For Healthcare Staff</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Manage reception check-ins, call next queue tokens, pause sessions, and configure schedules.
                  </p>
                  <div className="mt-4 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenAuth('staff_login')}
                      className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      Hospital Staff Login
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs text-slate-500">
                <button
                  type="button"
                  onClick={onOpenPublicDisplay}
                  className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E] hover:underline cursor-pointer"
                >
                  <Monitor className="h-3.5 w-3.5" />
                  Open Public Waiting-Room Display
                </button>
                <span>·</span>
                <span>Centralized Role-Based Access</span>
                <span>·</span>
                <span>Synthetic Demonstration Records</span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm">
                <img
                  src={heroAtriumImg}
                  alt="Modern hospital outpatient reception and digital queue check-in desk"
                  className="h-72 w-full object-cover sm:h-96"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 1. How MedLink Works */}
        <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              How MedLink Works
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
              A predictable three-step workflow connecting outpatient booking desks, doctors, and waiting rooms.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <span className="font-mono-tabular text-xs font-bold text-[#0F766E]">STEP 01</span>
                <CalendarCheck className="h-5 w-5 text-[#0F766E]" />
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold text-slate-900">
                Book Outpatient Appointment
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Select a registered hospital or clinic, department, doctor, date, and verified open time slot without double-booking conflicts.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <span className="font-mono-tabular text-xs font-bold text-[#0F766E]">STEP 02</span>
                <Ticket className="h-5 w-5 text-[#0F766E]" />
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold text-slate-900">
                Receive Unique Digital Token
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Every scheduled visit and walk-in registration generates a unique department token number linked to the doctor&apos;s active queue.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <span className="font-mono-tabular text-xs font-bold text-[#0F766E]">STEP 03</span>
                <Clock className="h-5 w-5 text-[#0F766E]" />
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold text-slate-900">
                Track Live Queue & Wait Estimate
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Follow currently serving tokens, patients ahead, and transparent waiting-time estimates that synchronize automatically as consultations progress.
              </p>
            </div>
          </div>
        </section>

        {/* 2, 3, 4, 5. Core Features */}
        <section id="features" className="border-y border-slate-200 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                  <img
                    src={consultRoomImg}
                    alt="Clean outpatient consultation suite"
                    className="h-72 w-full object-cover sm:h-80"
                  />
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                  {WAITING_TIME_DISCLAIMER}
                </p>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5">
                  <CalendarCheck className="h-5 w-5 text-[#0F766E]" />
                  <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                    Appointment Booking
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Guided slot selection, instant rescheduling, and atomic cancellation that releases unused time slots immediately.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5">
                  <Ticket className="h-5 w-5 text-[#0F766E]" />
                  <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                    Digital Token Management
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Deterministic queue numbering across hospitals, clinics, and departments with clear walk-in and scheduled check-in tracking.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5">
                  <Clock className="h-5 w-5 text-[#0F766E]" />
                  <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                    Real-Time Queue Tracking
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Live queue synchronization across patient portals and waiting-room screens without manual page refreshes.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5">
                  <Users className="h-5 w-5 text-[#0F766E]" />
                  <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                    Healthcare Staff Management
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Dedicated staff workflows for calling next tokens, managing doctor delays, pausing queues, and organizing department schedules.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Benefits for Patients & Hospitals */}
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-7">
              <h3 className="font-display text-xl font-bold text-slate-900">
                Benefits for Patients
              </h3>
              <ul className="mt-4 space-y-3 text-sm text-slate-600">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                  <span>Reduced crowding in waiting rooms with recommended arrival windows.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                  <span>Full visibility into patients ahead, currently serving token, and doctor status.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                  <span>Simple self-service rescheduling and cancellation directly from My Appointments.</span>
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-7">
              <h3 className="font-display text-xl font-bold text-slate-900">
                Benefits for Hospitals & Clinics
              </h3>
              <ul className="mt-4 space-y-3 text-sm text-slate-600">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                  <span>Unified reception check-in for scheduled bookings and walk-in registrations.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                  <span>Less front-desk inquiry overhead via live waiting-room token displays.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                  <span>Centralized department, doctor schedule, and consultation duration configuration.</span>
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* 7. Privacy & Security Information */}
        <section id="about" className="border-t border-slate-200 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
            <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-6 sm:p-8">
              <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
                    <span>Role-Based Access Control</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    Centralized Firebase Authentication and strict Firestore security rules keep patient and staff operations separated. Public sign-ups never grant staff privileges.
                  </p>
                </div>

                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Lock className="h-4 w-4 text-[#0F766E]" />
                    <span>Zero-PII Public Queue Screens</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    Waiting-room displays render anonymous digital tokens, department names, and doctor queue status only — never patient names or clinical notes.
                  </p>
                </div>

                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Activity className="h-4 w-4 text-[#0F766E]" />
                    <span>Non-Triage Administrative Guarantee</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    MedLink strictly manages appointments and queue tokens using deterministic scheduling rules. It never diagnoses, triages, or reorders patients by symptoms.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white py-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div>
            <span className="font-semibold text-slate-800">MedLink</span>
            <span className="mx-2">·</span>
            <span>Intelligent Hospital Appointment & Queue Management System (Synthetic Demo Data)</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#home" className="hover:text-slate-800">Home</a>
            <a href="#how-it-works" className="hover:text-slate-800">How It Works</a>
            <a href="#features" className="hover:text-slate-800">Features</a>
            <a href="#about" className="hover:text-slate-800">Privacy & Security</a>
            <button
              type="button"
              onClick={onOpenPublicDisplay}
              className="hover:text-slate-800 cursor-pointer"
            >
              Public Queue Display
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
