import { useEffect } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { addMonths } from 'date-fns';
import { AppLayout } from './components/layout/AppLayout';
import { AmbientBackground } from './components/layout/AmbientBackground';
import { DeepLinkHandler } from './components/DeepLinkHandler';
import { ToastContainer } from './components/ui';
import { DashboardPage } from './modules/dashboard/DashboardPage';
import { TasksPage } from './modules/tasks/TasksPage';
import { HabitsPage } from './modules/habits/HabitsPage';
import { FitnessPage } from './modules/fitness/FitnessPage';
import { FinancePage } from './modules/finance/FinancePage';
import { JournalPage } from './modules/journal/JournalPage';
import { GoalsPage } from './modules/goals/GoalsPage';
import { CalendarPage } from './modules/calendar/CalendarPage';
import { LearningPage } from './modules/learning/LearningPage';
import { IntelligencePage } from './modules/intelligence/IntelligencePage';
import { WeeklyReviewPage } from './modules/review/WeeklyReviewPage';
import { SettingsPage } from './modules/settings/SettingsPage';
import { PrivacyPage } from './modules/settings/PrivacyPage';
import { InstallGuidePage } from './modules/settings/InstallGuidePage';
import { ShortcutsGuidePage } from './modules/settings/ShortcutsGuidePage';
import { FeedbackPage } from './modules/settings/FeedbackPage';
import { seedDatabase } from './db/seeds';
import { startBridgeSync } from './modules/bridge/sync';
import { db } from './db/database';
import { AuthGate } from './auth/AuthGate';
import { PendingApprovalPage } from './auth/PendingApprovalPage';
import { OTPRequestPage } from './auth/OTPRequestPage';
import { OTPVerificationPage } from './auth/OTPVerificationPage';
import { SuspendedPage } from './auth/SuspendedPage';
import { AdminGuard } from './admin/AdminGuard';
import { AdminLayout } from './admin/AdminLayout';
import { AdminOverviewPage } from './admin/AdminOverviewPage';
import { AdminUsersPage } from './admin/AdminUsersPage';
import { AdminUserDetailPage } from './admin/AdminUserDetailPage';
import { AdminProductPage } from './admin/AdminProductPage';
import { AdminFeedbackPage } from './admin/AdminFeedbackPage';

export function App() {
  useEffect(() => {
    seedDatabase().catch(console.error);
    checkRecurringTransactions();
    // Ira Sync Bridge: pull queued entries on open / foreground.
    // No-op unless enabled in Settings.
    return startBridgeSync();
  }, []);

  return (
    <HashRouter>
      <AmbientBackground />
      <ToastContainer />
      <DeepLinkHandler />
      <Routes>
        {/* ── Auth-only routes (outside AppLayout + AuthGate) ── */}
        <Route path="/pending"    element={<PendingApprovalPage />} />
        <Route path="/signin"     element={<OTPRequestPage />} />
        <Route path="/verify-otp" element={<OTPVerificationPage />} />
        <Route path="/suspended"  element={<SuspendedPage />} />

        {/* ── Admin routes ── */}
        <Route path="/admin" element={<AuthGate><AdminGuard /></AuthGate>}>
          <Route element={<AdminLayout />}>
            <Route index          element={<AdminOverviewPage />} />
            <Route path="users"   element={<AdminUsersPage />} />
            <Route path="users/:userId" element={<AdminUserDetailPage />} />
            <Route path="product" element={<AdminProductPage />} />
            <Route path="feedback" element={<AdminFeedbackPage />} />
          </Route>
        </Route>

        {/* ── Main app routes ── */}
        <Route path="/" element={
          <AuthGate>
            <AppLayout />
          </AuthGate>
        }>
          <Route index element={<DashboardPage />} />
          <Route path="tasks"            element={<TasksPage />} />
          <Route path="habits"           element={<HabitsPage />} />
          <Route path="fitness"          element={<FitnessPage />} />
          <Route path="fitness/*"        element={<FitnessPage />} />
          <Route path="finance"          element={<FinancePage />} />
          <Route path="journal"          element={<JournalPage />} />
          <Route path="goals"            element={<GoalsPage />} />
          <Route path="calendar"         element={<CalendarPage />} />
          <Route path="learning"         element={<LearningPage />} />
          <Route path="settings"         element={<SettingsPage />} />
          <Route path="settings/privacy" element={<PrivacyPage />} />
          <Route path="settings/install" element={<InstallGuidePage />} />
          <Route path="settings/shortcuts" element={<ShortcutsGuidePage />} />
          <Route path="settings/feedback" element={<FeedbackPage />} />
          <Route path="intelligence"     element={<IntelligencePage />} />
          <Route path="review"           element={<WeeklyReviewPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>

        {/* Fallback for unmatched top-level paths */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}

/** Auto-create recurring transactions — uses date-fns addMonths to avoid month overflow */
async function checkRecurringTransactions() {
  try {
    const recurring = await db.transactions
      .filter(t => t.isRecurring && !!t.recurringFrequency)
      .toArray();
    const today = new Date().toISOString().slice(0, 10);

    for (const txn of recurring) {
      if (!txn.date || !txn.recurringFrequency) continue;
      try {
        let next = new Date(txn.date);

        while (next.toISOString().slice(0, 10) < today) {
          if (txn.recurringFrequency === 'daily')   next.setDate(next.getDate() + 1);
          else if (txn.recurringFrequency === 'weekly') next.setDate(next.getDate() + 7);
          else if (txn.recurringFrequency === 'monthly') next = addMonths(next, 1);
          else if (txn.recurringFrequency === 'yearly')  next.setFullYear(next.getFullYear() + 1);
          else break;

          const nextStr = next.toISOString().slice(0, 10);
          if (nextStr > today) break;

          const exists = await db.transactions
            .filter(t => t.recurringParentId === txn.id && t.date === nextStr)
            .count();

          if (!exists) {
            const now = new Date().toISOString();
            await db.transactions.add({
              ...txn,
              id: undefined,
              date: nextStr,
              recurringParentId: txn.id,
              isRecurring: false,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
      } catch (innerErr) {
        console.warn('[recurring] failed for txn', txn.id, innerErr);
      }
    }
  } catch (err) {
    console.warn('[recurring]', err);
  }
}
