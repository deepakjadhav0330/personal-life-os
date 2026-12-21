import { db } from '../../db/database';
import type {
  PaymentMethod, TaskCategory, TaskPriority, TaskStatus, TransactionType,
} from '../../db/schema';
import type { BridgeEntry } from './types';

// Importers map bridge payloads onto the real Dexie tables.
// Each throws an Error with a human-readable reason on invalid input;
// the sync layer acks those entries as rejected instead of retrying forever.

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function dateStr(v: unknown): string | undefined {
  const s = str(v);
  return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

async function importTask(payload: Record<string, unknown>, now: string): Promise<void> {
  const title = str(payload.title);
  if (!title) throw new Error('task payload missing title');
  await db.tasks.add({
    title,
    description: str(payload.description),
    dueDate: dateStr(payload.dueDate),
    dueTime: str(payload.dueTime),
    priority: oneOf<TaskPriority>(payload.priority, ['high', 'medium', 'low'], 'medium'),
    category: oneOf<TaskCategory>(
      payload.category,
      ['personal', 'work', 'fitness', 'learning', 'finance', 'other'],
      'personal',
    ),
    status: oneOf<TaskStatus>(payload.status, ['pending', 'completed'], 'pending'),
    isRecurring: false,
    createdAt: now,
    updatedAt: now,
  });
}

async function importTransaction(payload: Record<string, unknown>, now: string): Promise<void> {
  const amount = num(payload.amount);
  if (amount === undefined || amount <= 0) throw new Error('transaction payload needs amount > 0');
  await db.transactions.add({
    type: oneOf<TransactionType>(payload.type, ['income', 'expense'], 'expense'),
    amount,
    currency: str(payload.currency) ?? 'INR',
    date: dateStr(payload.date) ?? todayStr(),
    category: str(payload.category) ?? 'other',
    paymentMethod: oneOf<PaymentMethod>(
      payload.paymentMethod,
      ['cash', 'card', 'upi', 'bank_transfer', 'other'],
      'other',
    ),
    description: str(payload.description) ?? str(payload.note),
    notes: str(payload.notes),
    isRecurring: false,
    createdAt: now,
    updatedAt: now,
  });
}

interface BridgeSet {
  exercise: string;
  weight?: number;
  unit?: string;
  reps?: number;
}

function parseSets(v: unknown): BridgeSet[] {
  if (!Array.isArray(v)) return [];
  const sets: BridgeSet[] = [];
  for (const item of v) {
    if (!isRecord(item)) continue;
    const exercise = str(item.exercise);
    if (!exercise) continue;
    sets.push({
      exercise,
      weight: num(item.weight),
      unit: str(item.unit),
      reps: num(item.reps),
    });
  }
  return sets;
}

async function importWorkout(payload: Record<string, unknown>, now: string): Promise<void> {
  const sets = parseSets(payload.sets);
  if (sets.length === 0) throw new Error('workout payload needs at least one set with an exercise name');

  const name = str(payload.name) ?? str(payload.type) ?? 'Workout';
  const muscles = Array.isArray(payload.muscles)
    ? payload.muscles.filter((m): m is string => typeof m === 'string' && !!m.trim())
    : undefined;

  const workoutId = await db.workouts.add({
    name,
    date: dateStr(payload.date) ?? todayStr(),
    startedAt: now,
    completedAt: now,
    duration: num(payload.duration),
    status: 'completed',
    notes: str(payload.notes),
    type: str(payload.type),
    muscles,
  });

  // Match the existing log-workout flow: exercise name lives in set.notes,
  // exerciseId is a local grouping id, and weights are stored in lbs.
  // Payload weights default to lbs; unit: 'kg' is converted.
  const exerciseIds = new Map<string, number>();
  const setCounters = new Map<string, number>();
  const rows = sets.map((s, i) => {
    if (!exerciseIds.has(s.exercise)) exerciseIds.set(s.exercise, Date.now() + i);
    const setNumber = (setCounters.get(s.exercise) ?? 0) + 1;
    setCounters.set(s.exercise, setNumber);
    const weight = s.weight === undefined
      ? undefined
      : s.unit?.toLowerCase() === 'kg'
        ? Math.round(s.weight * 2.20462 * 10) / 10
        : s.weight;
    return {
      workoutId: workoutId as number,
      exerciseId: exerciseIds.get(s.exercise) as number,
      setNumber,
      weight,
      reps: s.reps === undefined ? undefined : Math.round(s.reps),
      isCompleted: true,
      notes: s.exercise,
      createdAt: now,
    };
  });
  await db.workoutSets.bulkAdd(rows);
}

/** Import one entry. Throws with a rejection reason on invalid/unknown input. */
export async function importBridgeEntry(entry: BridgeEntry): Promise<void> {
  if (!isRecord(entry.payload)) throw new Error('payload must be an object');
  const now = new Date().toISOString();
  switch (entry.type) {
    case 'task':
      return importTask(entry.payload, now);
    case 'transaction':
      return importTransaction(entry.payload, now);
    case 'workout':
      return importWorkout(entry.payload, now);
    default:
      throw new Error(`unsupported entry type: ${entry.type}`);
  }
}
