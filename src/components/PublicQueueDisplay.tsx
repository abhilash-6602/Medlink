import React, { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowLeft, Clock, Monitor, PauseCircle } from 'lucide-react';
import { getDepartmentName, getDoctorById, getOrgById, WAITING_TIME_DISCLAIMER } from '../lib/queueEngine';
import { Department, Doctor, DoctorQueue, Organization } from '../types/medibridge';

interface PublicQueueDisplayProps {
  organizations: Organization[];
  departments: Department[];
  doctors: Doctor[];
  queues: DoctorQueue[];
  onBack: () => void;
  backLabel?: string;
}

export const PublicQueueDisplay: React.FC<PublicQueueDisplayProps> = ({
  organizations,
  departments,
  doctors,
  queues,
  onBack,
  backLabel = 'Return',
}) => {
  const [selectedOrgId, setSelectedOrgId] = useState<string>('all');
  const [clockText, setClockText] = useState<string>(
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const visibleQueues = useMemo(() => {
    if (selectedOrgId === 'all') return queues;
    return queues.filter((q) => q.organizationId === selectedOrgId);
  }, [queues, selectedOrgId]);

  return (
    <div className="min-h-screen bg-[#0F172A] text-white flex flex-col">
      {/* Lobby Top Bar */}
      <header className="border-b border-slate-800 bg-slate-900/90 px-4 py-4 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{backLabel}</span>
            </button>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F766E] text-white">
                <Monitor className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold tracking-tight text-white">
                  MedLink — Waiting-Room Token Board
                </h1>
                <p className="text-xs text-slate-400">
                  Anonymous live queue tokens only · Zero personal patient information displayed
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <select
              aria-label="Filter facility"
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100"
            >
              <option value="all">All Registered Facilities</option>
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name.replace(' (Synthetic Demo)', '')}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5 font-mono-tabular text-sm font-bold text-teal-400">
              <Clock className="h-4 w-4" />
              <span>{clockText}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Queue Token Cards */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-8">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {visibleQueues.map((q) => {
            const doc = getDoctorById(q.doctorId, doctors);
            const org = getOrgById(q.organizationId, organizations);
            const deptName = getDepartmentName(q.departmentId, departments);
            const isPaused = q.status === 'paused';

            return (
              <section
                key={q.id}
                className="rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-5 shadow-lg"
              >
                <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-teal-400">
                      {deptName}
                    </p>
                    <h2 className="mt-1 font-display text-xl font-bold text-white">
                      {doc?.name || q.doctorId}
                    </h2>
                    <p className="text-xs text-slate-400">
                      {org?.name.replace(' (Synthetic Demo)', '')}
                    </p>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold ${
                      isPaused
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        : 'border-teal-500/40 bg-teal-500/10 text-teal-300'
                    }`}
                  >
                    {isPaused ? <PauseCircle className="h-3.5 w-3.5" /> : <Activity className="h-3.5 w-3.5" />}
                    <span>{isPaused ? 'Paused' : 'Active'}</span>
                  </span>
                </div>

                {/* Now Serving */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-teal-500/30 bg-teal-950/40 p-4">
                    <p className="text-xs uppercase tracking-wide text-teal-300">Now Serving</p>
                    <p className="mt-1 font-mono-tabular text-3xl font-bold text-white">
                      {q.currentServingToken || '—'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                    <p className="text-xs uppercase tracking-wide text-slate-400">
                      Next Waiting ({q.waitingTokens.length})
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {q.waitingTokens.length === 0 ? (
                        <span className="text-sm text-slate-500">Queue empty</span>
                      ) : (
                        q.waitingTokens.slice(0, 4).map((tok) => (
                          <span
                            key={tok}
                            className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 font-mono-tabular text-xs font-bold text-slate-100"
                          >
                            {tok}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span className="font-mono-tabular">
                    Avg consultation: ~{q.avgConsultationMinutes} mins
                  </span>
                  {q.delayMinutes > 0 && (
                    <span className="text-amber-300 font-medium">
                      Delay buffer: +{q.delayMinutes} mins {q.breakNote ? `(${q.breakNote})` : ''}
                    </span>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </main>

      <footer className="border-t border-slate-800 bg-slate-900/90 px-4 py-4 text-center text-xs text-slate-400">
        {WAITING_TIME_DISCLAIMER}
      </footer>
    </div>
  );
};
