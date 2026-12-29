"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppLayout from "@/components/AppLayout";
import { openReview } from "@/components/MonthReviewModal";
import RoutineForm, { Routine } from "@/components/RoutineForm";
import {
  Check, Plus, RefreshCw, Trash2, Pencil, ChevronRight, Lock, History, Clock, AlertTriangle,
  ListChecks, Repeat, ClipboardCheck, X,
} from "lucide-react";
import api from "@/lib/api";
import { useNotification } from '@/components/NotificationContext';

const FREQUENCY_LABEL: Record<string, string> = {
  DAILY: "Daily",
  WEEKLY: "Weekly",
  BI_WEEKLY: "Bi-weekly",
  MONTHLY: "Monthly",
  CUSTOM_DAYS: "Custom",
  ONCE: "One-off",
};

const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Whole days from dueDate (YYYY-MM-DD) to today; positive when it is in the past. */
const daysLate = (dueDate: string) => {
  const [y, m, d] = dueDate.split("-").map(Number);
  const today = new Date();
  return Math.round(
    (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(y, m - 1, d)) / 86400000
  );
};

/** "Today", "Yesterday" or "18 Oct" for a task's due date. */
const dueDayLabel = (dueDate: string) => {
  const late = daysLate(dueDate);
  if (late === 0) return "Today";
  if (late === 1) return "Yesterday";
  const [y, m, d] = dueDate.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

const describeSchedule = (r: Routine) => {
  switch (r.frequency) {
    case "WEEKLY":
      return r.dayOfWeek
        ? r.dayOfWeek.split(",").map(d => d.slice(0, 3).toLowerCase()).join(", ")
        : "Weekly";
    case "BI_WEEKLY":
    case "MONTHLY":
      return r.daysOfMonth ? `Day ${r.daysOfMonth} of each month` : FREQUENCY_LABEL[r.frequency];
    case "CUSTOM_DAYS":
      return `Every ${r.intervalDays || 1} days`;
    case "ONCE":
      return r.anchorDate || "One-off";
    default:
      return "Every day";
  }
};

function ActivitiesPageInner() {
  const { ask, showToast } = useNotification();
  const router = useRouter();
  const searchParams = useSearchParams();
  const highlightLogId = searchParams.get("logId");

  // Which pop-up is open: the checklist, the routines, or none (the three buttons).
  const [activeTab, setActiveTab] = useState<"TODAY" | "ROUTINES" | null>(
    searchParams.get("tab") === "ROUTINES" ? "ROUTINES" : highlightLogId || searchParams.get("tab") === "TODAY" ? "TODAY" : null);
  const [logs, setLogs] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [userRole, setUserRole] = useState("");

  const [editing, setEditing] = useState<Routine | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [historyFor, setHistoryFor] = useState<any | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const isAdmin = userRole === "ADMIN";

  useEffect(() => {
    if (typeof window !== "undefined") {
      const userStr = localStorage.getItem("user");
      if (userStr) {
        try { setUserRole(JSON.parse(userStr).role || ""); } catch {}
      }
    }
  }, []);

  // Both lists load up front: the buttons show their counts.
  useEffect(() => {
    if (activeTab === "ROUTINES") fetchTemplates();
    else fetchTodayLogs();
  }, [activeTab]);
  useEffect(() => { fetchTemplates(); fetchTodayLogs(); }, []);

  // Monthly review button: sign-off and leg checks for the month that is due (else this month).
  const [review, setReview] = useState<{ month: string; signed: number; of: number; allSigned: boolean } | null>(null);
  useEffect(() => {
    const load = () => api.get("/review/due")
      .then(d => api.get(`/review/${d.data.month || new Date().toISOString().slice(0, 7)}/status`))
      .then(s => setReview(s.data)).catch(() => setReview(null));
    load();
    window.addEventListener("review-signed", load);
    return () => window.removeEventListener("review-signed", load);
  }, []);

  const fetchTodayLogs = async () => {
    try {
      setLoading(true);
      const res = await api.get("/activities/today");
      setLogs(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const fetchTemplates = async () => {
    try {
      setLoading(true);
      const res = await api.get("/activities/templates");
      setTemplates(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const openHistory = async (routine: any) => {
    setHistoryFor(routine);
    setHistoryLoading(true);
    try {
      let res;
      if (routine.chainId) {
        res = await api.get(`/activities/chains/${routine.chainId}/history`);
      } else {
        res = await api.get(`/activities/templates/${routine.id}/history`);
      }
      setHistory(res.data);
    } catch (err) {
      console.error(err);
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const [completingLog, setCompletingLog] = useState<any | null>(null);
  const [completeNotes, setCompleteNotes] = useState("");
  const [scheduleFollowUp, setScheduleFollowUp] = useState(false);
  const [followUpTitle, setFollowUpTitle] = useState("");
  const [followUpDays, setFollowUpDays] = useState("80");

  const handleComplete = (log: any) => {
    setCompletingLog(log);
    setCompleteNotes("");
    setScheduleFollowUp(false);
    setFollowUpTitle("");
    setFollowUpDays("80");
  };

  const handleConfirmComplete = async (id: number) => {
    try {
      const payload: any = { status: "COMPLETED", notes: completeNotes };
      if (scheduleFollowUp && followUpTitle) {
        payload.followUp = {
          title: followUpTitle,
          daysAfter: parseInt(followUpDays, 10) || 1
        };
      }
      await api.patch(`/activities/logs/${id}/status`, payload);
      setCompletingLog(null);
      fetchTodayLogs();
    } catch (err) {
      showToast("Failed to complete task", "error");
    }
  };

  const handleOpenTask = (log: any) => {
    const route = log.activityDetails?.actionRoute;
    if (route) router.push(`${route}?logId=${log.id}`);
  };

  const handleDeleteTemplate = async (routine: any) => {
    if (!(await ask(`Delete the routine "${routine.title}"?`, "danger"))) return;
    try {
      await api.delete(`/activities/templates/${routine.id}`);
      fetchTemplates();
    } catch (err: any) {
      showToast(err?.response?.data?.message || "Failed to delete routine", "error");
    }
  };

  const pendingLogs = logs.filter(l => l.status === "PENDING" || l.status === "OVERDUE");
  const completedLogs = logs.filter(l => l.status === "COMPLETED");
  // Carried over from earlier days - the server sorts these to the front.
  const overdueCount = pendingLogs.filter(l => l.status === "OVERDUE").length;

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto">
        <h1 className="text-2xl font-bold text-text mb-4">Farm Chores</h1>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <ChoreButton icon={Repeat} title="Manage Routines" onClick={() => setActiveTab("ROUTINES")}
            tone="bg-sky-50 text-sky-800 border-sky-200" value={templates.length} unit="routines"
            note={`${templates.filter(t => (t.frequency || "").toUpperCase() === "DAILY").length} daily`} />
          <ChoreButton icon={ListChecks} title="Today's Checklist" onClick={() => setActiveTab("TODAY")}
            tone={overdueCount ? "bg-red-50 text-red-700 border-red-200" : pendingLogs.length ? "bg-amber-50 text-amber-800 border-amber-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"}
            value={pendingLogs.length} unit="to do"
            note={overdueCount ? `${overdueCount} late` : `${completedLogs.length} done`} />
          <ChoreButton icon={ClipboardCheck} title="Monthly review" onClick={() => openReview(review?.month)}
            tone={review?.allSigned ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-violet-50 text-violet-800 border-violet-200"}
            value={review ? `${review.signed}/${review.of}` : "–"} unit="signed"
            note={review ? new Date(`${review.month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : ""} />
        </div>
      </div>

      {activeTab && (
        <div className="fixed inset-0 z-[2000] bg-black/50 flex sm:items-center sm:justify-center sm:p-4" onClick={() => setActiveTab(null)}>
          <div className="bg-[#F0F4F1] w-full max-w-3xl h-[100dvh] sm:h-auto sm:max-h-[90vh] sm:rounded-2xl flex flex-col overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="shrink-0 flex items-center gap-2 px-4 py-3 bg-[#1b4332] text-white">
              {activeTab === "TODAY" ? <ListChecks size={19} /> : <Repeat size={19} />}
              <div className="font-black text-[17px] flex-1">{activeTab === "TODAY" ? "Today's Checklist" : "Manage Routines"}</div>
              <button type="button" onClick={() => setActiveTab(null)} aria-label="Close" className="p-1 opacity-80 hover:opacity-100"><X size={20} /></button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
        {loading ? (
          <div className="flex items-center justify-center p-8 text-text3">
            <RefreshCw className="animate-spin w-5 h-5 mr-2" /> Loading...
          </div>
        ) : (
          <>
            {activeTab === "TODAY" && (
              <div className="space-y-6">
                {pendingLogs.length === 0 && logs.length > 0 && (
                  <div className="bg-surface-green text-green-800 p-4 rounded-radius-custom border border-border-green flex items-center gap-3">
                    <Check className="w-5 h-5" />
                    <div>
                      <h3 className="font-semibold">All done for today!</h3>
                      <p className="text-sm opacity-90">Great job completing the chores.</p>
                    </div>
                  </div>
                )}

                {logs.length === 0 && (
                  <div className="bg-white text-text p-6 rounded-radius-custom border border-border text-center">
                    <h3 className="font-semibold mb-1">No special actions today</h3>
                    <p className="text-sm text-text3 mb-4">You only have regular feeding and milking today.</p>
                    <button onClick={() => setActiveTab("ROUTINES")} className="text-brand text-sm font-medium hover:underline">
                      Add a Routine
                    </button>
                  </div>
                )}

                {pendingLogs.length > 0 && (
                  <div>
                    <h2 className="text-sm font-semibold text-text3 uppercase mb-3 px-1">To Do ({pendingLogs.length})</h2>
                    {overdueCount > 0 && (
                      <div className="flex items-center gap-2 mb-3 px-3 py-2 rounded-md bg-red-50 border border-red-200 text-red-800 text-xs font-medium">
                        <AlertTriangle size={14} className="flex-shrink-0" />
                        {overdueCount} task{overdueCount === 1 ? "" : "s"} carried over from earlier days
                      </div>
                    )}
                    <div className="space-y-3">
                      {pendingLogs.map(log => {
                        const hasRoute = !!log.activityDetails?.actionRoute;
                        const highlighted = highlightLogId === String(log.id);
                        return (
                          <div
                            key={log.id}
                            className={`bg-white p-4 rounded-radius-custom border shadow-sm flex items-start gap-4 ${
                              highlighted ? "border-brand ring-2 ring-brand/20" : "border-border"
                            }`}
                          >
                            <button
                              onClick={() => handleComplete(log)}
                              aria-label="Mark as done"
                              className="mt-0.5 w-6 h-6 rounded-full border-2 border-border flex items-center justify-center hover:border-brand hover:bg-brand/5 text-transparent hover:text-brand transition-colors flex-shrink-0"
                            >
                              <Check size={16} />
                            </button>
                            <div
                              className={`flex-1 ${hasRoute ? "cursor-pointer" : ""}`}
                              onClick={() => hasRoute && handleOpenTask(log)}
                            >
                              <h3 className="font-medium text-text text-[15px]">{log.activityDetails?.title}</h3>
                              {log.activityDetails?.description && (
                                <p className="text-sm text-text3 mt-1">{log.activityDetails.description}</p>
                              )}
                              <div className="flex items-center gap-3 mt-1.5 text-[11px] text-text3">
                                {log.dueDate && (
                                  <span className={`inline-flex items-center gap-1 ${log.status === "OVERDUE" ? "text-red-600 font-semibold" : ""}`}>
                                    <Clock size={11} /> Due {dueDayLabel(log.dueDate)}
                                    {log.dueTime && `, ${String(log.dueTime).slice(0, 5)}`}
                                  </span>
                                )}
                                {log.status === "OVERDUE" && (
                                  <span className="inline-flex items-center gap-1 text-red-600 font-semibold">
                                    <AlertTriangle size={11} /> {daysLate(log.dueDate)} day{daysLate(log.dueDate) === 1 ? "" : "s"} late
                                  </span>
                                )}
                                {log.staffDetails?.name && <span>Assigned to {log.staffDetails.name}</span>}
                              </div>
                              {hasRoute && (
                                <span className="inline-flex items-center gap-1 text-brand text-xs font-medium mt-2">
                                  Open task <ChevronRight size={13} />
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] uppercase font-bold px-2 py-1 rounded bg-surface border border-border text-text3">
                              {FREQUENCY_LABEL[log.activityDetails?.frequency] || log.activityDetails?.frequency}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {completedLogs.length > 0 && (
                  <div className="opacity-70">
                    <h2 className="text-sm font-semibold text-text3 uppercase mb-3 px-1">Completed ({completedLogs.length})</h2>
                    <div className="space-y-3">
                      {completedLogs.map(log => (
                        <div key={log.id} className="bg-surface p-4 rounded-radius-custom border border-border flex items-center justify-between gap-4">
                          <div className="flex items-center gap-4 flex-1 min-w-0">
                            <div className="mt-0.5 w-6 h-6 rounded-full bg-green-100 text-green-600 flex items-center justify-center flex-shrink-0">
                              <Check size={16} />
                            </div>
                            <div className="flex-1">
                              <h3 className="font-medium text-text line-through">{log.activityDetails?.title}</h3>
                              {log.staffDetails?.name && (
                                <p className="text-[11px] text-text3 mt-1">Done by {log.staffDetails.name}</p>
                              )}
                            </div>
                          </div>
                          <button
                            onClick={() => openHistory(log.activityDetails || log)}
                            aria-label="View history"
                            className="text-text3 hover:text-brand p-2 flex-shrink-0"
                          >
                            <History size={17} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === "ROUTINES" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-sm font-semibold text-text3 uppercase">Active Routines</h2>
                  <button
                    onClick={() => { setEditing(null); setShowForm(true); }}
                    className="text-brand text-sm font-medium flex items-center gap-1 hover:underline"
                  >
                    <Plus size={16} /> Add New
                  </button>
                </div>

                {templates.length === 0 && (
                  <div className="text-center p-8 bg-surface border border-border rounded-radius-custom text-text3 text-sm">
                    No routines defined yet.
                  </div>
                )}

                <div className="space-y-3">
                  {templates.map(t => (
                    <div key={t.id} className="bg-white p-4 rounded-radius-custom border border-border shadow-sm">
                      <div className="flex justify-between items-start gap-3">
                        <div className="min-w-0">
                          <h3 className="font-medium text-text text-[15px] flex items-center gap-1.5">
                            {t.title}
                            {t.systemKey && <Lock size={12} className="text-text3 flex-shrink-0" />}
                          </h3>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-surface border border-border text-text3">
                              {FREQUENCY_LABEL[t.frequency] || t.frequency}
                            </span>
                            <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700">{t.category}</span>
                            {t.reminderEnabled && (
                              <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-700">
                                Reminds every {t.reminderIntervalHours || 5}h
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-text3 mt-1.5">
                            {describeSchedule(t)}{t.dueTime ? ` at ${String(t.dueTime).slice(0, 5)}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center flex-shrink-0">
                          {t.actionRoute && (
                            <button
                              onClick={() => router.push(t.actionRoute)}
                              aria-label="Open task"
                              title="Open task"
                              className="text-brand hover:text-brand-dark p-2 mr-1"
                            >
                              <ChevronRight size={17} />
                            </button>
                          )}
                          <button
                            onClick={() => openHistory(t)}
                            aria-label="View history"
                            className="text-text3 hover:text-brand p-2"
                          >
                            <History size={17} />
                          </button>
                          <button
                            onClick={() => { setEditing(t); setShowForm(true); }}
                            aria-label="Edit routine"
                            className="text-text3 hover:text-brand p-2"
                          >
                            <Pencil size={17} />
                          </button>
                          {!t.systemKey && (
                            <button
                              onClick={() => handleDeleteTemplate(t)}
                              aria-label="Delete routine"
                              className="text-text3 hover:text-red-500 p-2"
                            >
                              <Trash2 size={17} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <RoutineForm
          routine={editing}
          isAdmin={isAdmin}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={fetchTemplates}
        />
      )}

      {historyFor && (
        <div className="fixed inset-0 z-[2050] flex items-end sm:items-center justify-center bg-black/50">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-radius-custom shadow-xl max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between p-4 border-b border-border sticky top-0 bg-white">
              <div>
                <h2 className="font-semibold text-text">{historyFor.title || historyFor.activityDetails?.title}</h2>
                <div className="text-xs text-text3 flex items-center gap-2">
                  <span>Tracking history</span>
                  {historyFor.actionRoute && (
                    <>
                      <span>&bull;</span>
                      <button
                        onClick={() => router.push(historyFor.actionRoute)}
                        className="text-brand hover:underline font-medium flex items-center"
                      >
                        Open task records <ChevronRight size={12} />
                      </button>
                    </>
                  )}
                </div>
              </div>
              <button onClick={() => setHistoryFor(null)} className="text-text3 hover:text-text text-sm font-medium px-2">
                Close
              </button>
            </div>
            <div className="p-4">
              {historyLoading ? (
                <div className="flex items-center justify-center p-6 text-text3">
                  <RefreshCw className="animate-spin w-4 h-4 mr-2" /> Loading...
                </div>
              ) : history.length === 0 ? (
                <p className="text-sm text-text3 text-center py-6">Nothing recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {history.map(h => (
                    <div key={h.id} className="flex flex-col border border-border rounded-md p-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-medium text-text">{h.activityDetails?.title} - {h.dueDate}</p>
                          {h.staffDetails?.name && <p className="text-[11px] text-text3">{h.staffDetails.name}</p>}
                        </div>
                        <span
                          className={`text-[10px] uppercase font-bold px-2 py-1 rounded ${
                            h.status === "COMPLETED"
                              ? "bg-green-50 text-green-700"
                              : h.status === "OVERDUE"
                              ? "bg-red-50 text-red-700"
                              : h.status === "SKIPPED"
                              ? "bg-surface text-text3"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {h.status}
                        </span>
                      </div>
                      {h.notes && (
                        <div className="mt-2 text-xs text-text bg-surface p-2 rounded border border-border">
                          {h.notes}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {completingLog && (
        <div className="fixed inset-0 z-[2060] flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white w-full max-w-sm rounded-xl shadow-xl p-5">
            <h2 className="font-bold text-lg text-text mb-1">Complete Task</h2>
            <p className="text-sm text-text3 mb-4">{completingLog.activityDetails?.title}</p>
            
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-text3 mb-1">Completion Notes</label>
                <textarea
                  value={completeNotes}
                  onChange={e => setCompleteNotes(e.target.value)}
                  className="w-full border border-border rounded-md p-2 text-sm"
                  rows={2}
                  placeholder="Any details..."
                />
              </div>

              <label className="flex items-center gap-2 text-sm font-medium text-text">
                <input
                  type="checkbox" checked={scheduleFollowUp}
                  onChange={e => setScheduleFollowUp(e.target.checked)}
                  className="w-4 h-4 accent-[color:var(--brand,#2F855A)]"
                />
                Schedule follow-up task?
              </label>

              {scheduleFollowUp && (
                <div className="space-y-3 pl-6 border-l-2 border-border ml-2">
                  <div>
                    <label className="block text-xs font-semibold text-text3 mb-1">Follow-up Title</label>
                    <input
                      type="text" value={followUpTitle} onChange={e => setFollowUpTitle(e.target.value)}
                      className="w-full border border-border rounded-md p-2 text-sm"
                      placeholder="e.g. Prepare cut off"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-text3 mb-1">Days after today</label>
                    <input
                      type="number" value={followUpDays} onChange={e => setFollowUpDays(e.target.value)}
                      className="w-full border border-border rounded-md p-2 text-sm"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button
                onClick={() => { setCompletingLog(null); setCompleteNotes(""); setScheduleFollowUp(false); }}
                className="px-4 py-2 text-sm font-medium text-text3 hover:text-text"
              >
                Cancel
              </button>
              <button
                onClick={() => handleConfirmComplete(completingLog.id)}
                className="px-4 py-2 bg-brand text-white text-sm font-medium rounded-md hover:bg-brand-dark"
              >
                Mark Done
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}

/** One of the three Farm Chores buttons: a big number and what it counts; opens its pop-up. */
function ChoreButton({ icon: Icon, title, value, unit, note, tone, onClick }: {
  icon: React.ElementType; title: string; value: number | string; unit: string; note: string; tone: string; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick}
      className={`text-left rounded-2xl border-2 p-4 sm:p-5 transition hover:shadow-md active:scale-[0.99] ${tone}`}>
      <div className="flex items-center gap-2 text-[14px] font-black"><Icon size={18} /> {title}<ChevronRight size={16} className="ml-auto opacity-60" /></div>
      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-[34px] font-black tabular-nums leading-none">{value}</span>
        <span className="text-[13px] font-bold opacity-75">{unit}</span>
      </div>
      {note && <div className="mt-1 text-[12px] font-bold opacity-70">{note}</div>}
    </button>
  );
}

export default function ActivitiesPage() {
  return (
    <Suspense fallback={null}>
      <ActivitiesPageInner />
    </Suspense>
  );
}
