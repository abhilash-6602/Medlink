import React, { useEffect, useState } from 'react';
import { AlertCircle, Globe, MessageSquare, Send, ShieldCheck, X } from 'lucide-react';
import { auth } from '../lib/firebase';
import { getDepartmentName, getDoctorById, getOrgById, WAITING_TIME_DISCLAIMER } from '../lib/queueEngine';
import {
  Appointment,
  Department,
  Doctor,
  DoctorQueue,
  Organization,
  SupportedLanguage,
  UserProfile,
} from '../types/medibridge';

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  organizations: Organization[];
  departments: Department[];
  doctors: Doctor[];
  queues: DoctorQueue[];
  appointments: Appointment[];
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

const SAMPLE_PROMPTS: Record<SupportedLanguage, string[]> = {
  en: [
    'What is my current queue token and estimated wait time?',
    'How do I reschedule or cancel an appointment?',
    'Which doctors currently have active queues?',
  ],
  te: [
    'నా ప్రస్తుత టోకెన్ మరియు అంచనా వేచి ఉండే సమయం ఎంత?',
    'నా అపాయింట్‌మెంట్‌ను ఎలా రీషెడ్యూల్ చేయాలి?',
  ],
  hi: [
    'मेरा वर्तमान टोकन नंबर और अनुमानित प्रतीक्षा समय क्या है?',
    'मैं अपनी अपॉइंटमेंट कैसे रीशेड्यूल करूं?',
  ],
};

export const AssistantDrawer: React.FC<AssistantDrawerProps> = ({
  open,
  onClose,
  profile,
  organizations,
  departments,
  doctors,
  queues,
  appointments,
}) => {
  const [language, setLanguage] = useState<SupportedLanguage>(profile?.preferredLanguage || 'en');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setLanguage(profile?.preferredLanguage || 'en');
  }, [profile?.preferredLanguage]);

  useEffect(() => {
    setMessages([]);
    setErrorMsg(null);
  }, [profile?.uid]);

  if (!open) return null;

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || busy) return;

    setErrorMsg(null);
    const nextHistory = [...messages, { role: 'user' as const, text: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setBusy(true);

    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : null;
      const myAppts = profile
        ? appointments.filter((a) => a.patientId === profile.uid).slice(0, 10)
        : [];

      const liveContext = {
        isDemoSession: Boolean(profile?.isDemoSession),
        userRole: profile?.activeDemoRole || 'guest',
        userName: profile?.displayName || 'Guest',
        appointments: myAppts.map((a) => ({
          tokenNumber: a.tokenNumber,
          doctorName: getDoctorById(a.doctorId, doctors)?.name || a.doctorId,
          organizationName: getOrgById(a.organizationId, organizations)?.name || a.organizationId,
          department: getDepartmentName(a.departmentId, departments),
          date: a.date,
          scheduledSlot: a.scheduledSlot,
          status: a.status,
          queuePosition: a.queuePosition,
          patientsAhead: a.patientsAhead,
          estimatedWaitMinutes: a.estimatedWaitMinutes,
          estimatedConsultTime: a.estimatedConsultTime,
        })),
        queues: queues.slice(0, 12).map((q) => ({
          doctorName: getDoctorById(q.doctorId, doctors)?.name || q.doctorId,
          organizationName: getOrgById(q.organizationId, organizations)?.name || q.organizationId,
          department: getDepartmentName(q.departmentId, departments),
          currentServingToken: q.currentServingToken,
          status: q.status,
          delayMinutes: q.delayMinutes,
          waitingCount: q.waitingTokens.length,
          avgConsultationMinutes: q.avgConsultationMinutes,
        })),
        providersSummary: organizations.map((o) => ({
          name: o.name,
          type: o.orgType,
          locality: o.locality,
          departments: o.departments.map((d) => getDepartmentName(d, departments)),
          minFee: Math.min(
            ...doctors
              .filter((doc) => doc.organizationId === o.id)
              .map((doc) => doc.consultationFee)
              .concat([300])
          ),
        })),
      };

      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          message: trimmed,
          language,
          history: messages.slice(-6),
          liveContext,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to get assistant response.');
      }

      setMessages([...nextHistory, { role: 'assistant', text: data.reply }]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach MedLink assistant.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="MedLink Administrative Assistant"
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E] text-white">
              <MessageSquare className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                MedLink Assistant
              </h2>
              <p className="text-[11px] text-slate-500">Queue & booking help (Non-medical)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close assistant drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Non-Triage Safety Banner + Language Selector */}
        <div className="border-b border-slate-200 bg-[#F8FAFC] px-5 py-3 space-y-2.5">
          <div className="flex items-start gap-2 text-[11px] text-slate-600">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
            <span>
              Administrative guidance only. Does not diagnose, triage symptoms, prescribe medicines, or reorder queues.
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Globe className="h-3.5 w-3.5 text-[#0F766E]" />
              <span>Language</span>
            </span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
            >
              <option value="en">English</option>
              <option value="te">తెలుగు (Telugu)</option>
              <option value="hi">हिन्दी (Hindi)</option>
            </select>
          </div>
        </div>

        {/* Chat Transcript */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-600">
                Ask about your digital queue token, estimated wait time, appointment rescheduling, or hospital schedules.
              </p>
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Suggested Questions
                </p>
                {SAMPLE_PROMPTS[language].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendPrompt(prompt)}
                    className="block w-full rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 text-left text-xs font-medium text-slate-800 hover:border-[#0F766E] transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div
                key={idx}
                className={`rounded-xl px-4 py-3 text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'ml-8 bg-[#0F766E] text-white'
                    : 'mr-6 border border-slate-200 bg-[#F8FAFC] text-slate-800 whitespace-pre-wrap'
                }`}
              >
                {msg.text}
              </div>
            ))
          )}

          {busy && (
            <div className="mr-6 rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3 text-xs text-slate-500">
              Checking live queue context...
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          className="border-t border-slate-200 bg-white p-4 space-y-2"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about tokens, slots, or hospital queues..."
              maxLength={800}
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#0F766E] text-white hover:bg-[#0D655E] disabled:opacity-50 cursor-pointer"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
          <p className="text-[10px] text-slate-400">{WAITING_TIME_DISCLAIMER}</p>
        </form>
      </div>
    </div>
  );
};
