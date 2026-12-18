import { useState, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useLocation } from 'react-router-dom';
import { db } from '../../db/database';
import { PageHeader } from '../../components/layout/PageHeader';
import { GlassCard, Button, Tabs, EmptyState, BottomSheet, ProgressBar, Modal } from '../../components/ui';
import { useAnalytics } from '../../analytics/AnalyticsContext';
import { useInterval } from '../../hooks/useInterval';
import { toast } from '../../stores/useToastStore';
import { todayStr, formatDate, getDaysAgo } from '../../utils/dates';
import { autoCompleteHabits } from '../../utils/habitAutoComplete';
import { useSetting } from '../../hooks/useSetting';
import { Input, Select } from '../../components/ui';
import {
  Scale, Dumbbell, Utensils, BarChart3, Plus, TrendingDown, TrendingUp, Minus, X,
  Edit2, ChevronDown, ChevronUp, ChevronRight,
} from 'lucide-react';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer
} from 'recharts';
import { format as dateFmt, subDays, parseISO } from 'date-fns';

type FitnessTab = 'body' | 'workouts' | 'nutrition' | 'analytics';

const GlassTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass-elevated rounded-input px-3 py-2 text-xs">
      <p className="text-content-muted mb-1">{label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} style={{ color: p.color }}>{p.value}</p>
      ))}
    </div>
  );
};

export function FitnessPage() {
  const [activeTab, setActiveTab] = useState<FitnessTab>('body');
  const location = useLocation();

  useEffect(() => {
    const tab = location.state?.autoTab as FitnessTab | undefined;
    if (tab) { setActiveTab(tab); window.history.replaceState({}, ''); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tabs = [
    { id: 'body', label: 'Body', icon: <Scale size={12} /> },
    { id: 'workouts', label: 'Workouts', icon: <Dumbbell size={12} /> },
    { id: 'nutrition', label: 'Nutrition', icon: <Utensils size={12} /> },
    { id: 'analytics', label: 'Analytics', icon: <BarChart3 size={12} /> },
  ];

  return (
    <div className="min-h-screen-dvh">
      <PageHeader title="Fitness" />
      <div className="px-4 pb-4 flex flex-col gap-3">
        <Tabs tabs={tabs} activeTab={activeTab} onChange={id => setActiveTab(id as FitnessTab)} variant="underline" scrollable />
        {activeTab === 'body' && <BodyTab />}
        {activeTab === 'workouts' && <WorkoutsTab />}
        {activeTab === 'nutrition' && <NutritionTab />}
        {activeTab === 'analytics' && <AnalyticsTab />}
      </div>
    </div>
  );
}

// ─── Body Tab ────────────────────────────────────────────────
function BodyTab() {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [measureType, setMeasureType] = useState('weight');
  const [measureValue, setMeasureValue] = useState('');
  const [measureDate, setMeasureDate] = useState(todayStr());
  const [_weightUnit] = useSetting('weightUnit', 'kg');
  const { track } = useAnalytics();

  const measurements = useLiveQuery(
    () => db.bodyMeasurements.orderBy('date').reverse().toArray(),
    [], [],
  );

  const weightData = measurements?.filter(m => m.type === 'weight').slice(0, 30).reverse() ?? [];
  const chartData = weightData.map(m => ({ date: dateFmt(parseISO(m.date), 'dd/MM'), value: m.value }));

  const latest = weightData[weightData.length - 1];
  const previous = weightData[weightData.length - 2];
  const delta = latest && previous ? latest.value - previous.value : 0;

  const saveMeasurement = async () => {
    const val = parseFloat(measureValue);
    if (!val || isNaN(val)) return;
    const unitMap: Record<string, string> = {
      weight: 'kg', body_fat: '%', waist: 'cm', chest: 'cm',
      hips: 'cm', arms: 'cm', shoulders: 'cm', thighs: 'cm', neck: 'cm', custom: 'cm',
    };
    await db.bodyMeasurements.add({
      date: measureDate, type: measureType as any,
      value: val, unit: unitMap[measureType] ?? 'cm',
      createdAt: new Date().toISOString(),
    });
    track('measurement_logged', { measurement_type: measureType });
    toast.success('Measurement saved!');
    // Auto-complete weigh-in/body-check habits
    autoCompleteHabits('measurement').then(done => {
      if (done.length) toast.success(`Habit${done.length > 1 ? 's' : ''} auto-done: ${done.join(', ')}`);
    });
    setMeasureValue(''); setIsFormOpen(false);
  };

  return (
    <>
      <div className="flex justify-end">
        <Button variant="primary" size="sm" leftIcon={<Plus size={14} />} onClick={() => setIsFormOpen(true)}>
          Log Measurement
        </Button>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-2">
        <GlassCard padding="sm" className="text-center">
          <p className="text-xl font-bold text-content-primary">{latest ? formatNumber(latest.value) : '—'}</p>
          <p className="text-xs text-content-muted mt-0.5">kg (current)</p>
        </GlassCard>
        <GlassCard padding="sm" className="text-center">
          <div className="flex items-center justify-center gap-1">
            {delta < 0 ? <TrendingDown size={14} className="text-success" /> : delta > 0 ? <TrendingUp size={14} className="text-danger" /> : <Minus size={14} className="text-content-muted" />}
            <p className={`text-xl font-bold ${delta < 0 ? 'text-success' : delta > 0 ? 'text-danger' : 'text-content-primary'}`}>
              {delta ? `${delta > 0 ? '+' : ''}${formatNumber(delta)}` : '—'}
            </p>
          </div>
          <p className="text-xs text-content-muted mt-0.5">since last</p>
        </GlassCard>
        <GlassCard padding="sm" className="text-center">
          <p className="text-xl font-bold text-content-primary">{weightData.length}</p>
          <p className="text-xs text-content-muted mt-0.5">entries</p>
        </GlassCard>
      </div>

      {/* Weight chart */}
      {chartData.length > 1 && (
        <GlassCard>
          <p className="text-[11px] font-semibold text-content-muted uppercase tracking-widest mb-3">Weight Trend</p>
          <ResponsiveContainer width="100%" height={160}>
            <LineChart data={chartData}>
              <XAxis dataKey="date" tick={{ fill: '#606080', fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis domain={['auto', 'auto']} tick={{ fill: '#606080', fontSize: 10 }} axisLine={false} tickLine={false} width={30} />
              <Tooltip content={<GlassTooltip />} />
              <Line type="monotone" dataKey="value" stroke="#7c3aed" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: '#7c3aed' }} />
            </LineChart>
          </ResponsiveContainer>
        </GlassCard>
      )}

      {/* History */}
      <GlassCard>
        <p className="text-[11px] font-semibold text-content-muted uppercase tracking-widest mb-3">Recent Measurements</p>
        {!measurements?.length ? (
          <p className="text-sm text-content-muted text-center py-4">No measurements yet</p>
        ) : (
          <div className="flex flex-col gap-2">
            {measurements.slice(0, 10).map(m => (
              <div key={m.id} className="flex items-center justify-between py-1.5 border-b border-white/[0.04] last:border-0">
                <div>
                  <p className="text-sm text-content-primary capitalize">{m.type.replace('_', ' ')}</p>
                  <p className="text-xs text-content-muted">{formatDate(m.date)}</p>
                </div>
                <p className="text-sm font-semibold text-content-primary">{m.value} {m.unit}</p>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      <BottomSheet open={isFormOpen} onClose={() => setIsFormOpen(false)} title="Log Measurement">
        <div className="flex flex-col gap-4">
          <Select
            label="Measurement Type"
            value={measureType}
            onChange={e => setMeasureType(e.target.value)}
            options={[
              { value: 'weight', label: 'Weight (kg)' },
              { value: 'body_fat', label: 'Body Fat (%)' },
              { value: 'waist', label: 'Waist (cm)' },
              { value: 'chest', label: 'Chest (cm)' },
              { value: 'hips', label: 'Hips (cm)' },
              { value: 'arms', label: 'Arms (cm)' },
            ]}
          />
          <Input label="Value" type="number" inputMode="decimal" value={measureValue} onChange={e => setMeasureValue(e.target.value)} placeholder="e.g. 75.5" autoFocus />
          <Input label="Date" type="date" value={measureDate} onChange={e => setMeasureDate(e.target.value)} />
          <Button variant="primary" onClick={saveMeasurement}>Save</Button>
        </div>
      </BottomSheet>
    </>
  );
}

// ─── Workout logging constants ────────────────────────────────
const WORKOUT_TEMPLATES = ['Push Day', 'Pull Day', 'Leg Day', 'Upper Body', 'Full Body', 'Cardio', 'Core'];

const ALL_MUSCLE_GROUPS = [
  { label: 'Chest',     value: 'Chest',     emoji: '🫁' },
  { label: 'Back',      value: 'Back',      emoji: '🏋️' },
  { label: 'Shoulders', value: 'Shoulders', emoji: '💪' },
  { label: 'Biceps',    value: 'Biceps',    emoji: '🦾' },
  { label: 'Triceps',   value: 'Triceps',   emoji: '💪' },
  { label: 'Legs',      value: 'Legs',      emoji: '🦵' },
  { label: 'Glutes',    value: 'Glutes',    emoji: '🍑' },
  { label: 'Core',      value: 'Core',      emoji: '⚡' },
  { label: 'Calves',    value: 'Calves',    emoji: '🦶' },
];

// Hardcoded exercise library — always available offline, no DB dependency
const EXERCISES_BY_MUSCLE: Record<string, { name: string; equipment: string }[]> = {
  Chest: [
    { name: 'Bench Press', equipment: 'Barbell' },
    { name: 'Incline Bench Press', equipment: 'Barbell' },
    { name: 'Decline Bench Press', equipment: 'Barbell' },
    { name: 'Dumbbell Bench Press', equipment: 'Dumbbell' },
    { name: 'Incline Dumbbell Press', equipment: 'Dumbbell' },
    { name: 'Dumbbell Flyes', equipment: 'Dumbbell' },
    { name: 'Cable Crossover', equipment: 'Cable' },
    { name: 'Chest Dip', equipment: 'Bodyweight' },
    { name: 'Push-Up', equipment: 'Bodyweight' },
    { name: 'Pec Deck', equipment: 'Machine' },
  ],
  Back: [
    { name: 'Deadlift', equipment: 'Barbell' },
    { name: 'Barbell Row', equipment: 'Barbell' },
    { name: 'Pull-Up', equipment: 'Bodyweight' },
    { name: 'Chin-Up', equipment: 'Bodyweight' },
    { name: 'Lat Pulldown', equipment: 'Cable' },
    { name: 'Seated Cable Row', equipment: 'Cable' },
    { name: 'Single-Arm Dumbbell Row', equipment: 'Dumbbell' },
    { name: 'T-Bar Row', equipment: 'Barbell' },
    { name: 'Face Pull', equipment: 'Cable' },
    { name: 'Hyperextension', equipment: 'Machine' },
  ],
  Shoulders: [
    { name: 'Overhead Press', equipment: 'Barbell' },
    { name: 'Dumbbell Shoulder Press', equipment: 'Dumbbell' },
    { name: 'Arnold Press', equipment: 'Dumbbell' },
    { name: 'Lateral Raises', equipment: 'Dumbbell' },
    { name: 'Front Raises', equipment: 'Dumbbell' },
    { name: 'Rear Delt Flyes', equipment: 'Dumbbell' },
    { name: 'Upright Row', equipment: 'Barbell' },
    { name: 'Cable Lateral Raise', equipment: 'Cable' },
  ],
  Biceps: [
    { name: 'Barbell Curl', equipment: 'Barbell' },
    { name: 'Dumbbell Curl', equipment: 'Dumbbell' },
    { name: 'Hammer Curl', equipment: 'Dumbbell' },
    { name: 'Preacher Curl', equipment: 'Barbell' },
    { name: 'Cable Curl', equipment: 'Cable' },
    { name: 'Incline Dumbbell Curl', equipment: 'Dumbbell' },
    { name: 'Concentration Curl', equipment: 'Dumbbell' },
  ],
  Triceps: [
    { name: 'Tricep Pushdown', equipment: 'Cable' },
    { name: 'Skull Crushers', equipment: 'Barbell' },
    { name: 'Close-Grip Bench Press', equipment: 'Barbell' },
    { name: 'Overhead Tricep Extension', equipment: 'Dumbbell' },
    { name: 'Tricep Dips', equipment: 'Bodyweight' },
    { name: 'Kickbacks', equipment: 'Dumbbell' },
    { name: 'Rope Pushdown', equipment: 'Cable' },
  ],
  Legs: [
    { name: 'Squat', equipment: 'Barbell' },
    { name: 'Leg Press', equipment: 'Machine' },
    { name: 'Romanian Deadlift', equipment: 'Barbell' },
    { name: 'Leg Curl', equipment: 'Machine' },
    { name: 'Leg Extension', equipment: 'Machine' },
    { name: 'Lunges', equipment: 'Dumbbell' },
    { name: 'Bulgarian Split Squat', equipment: 'Dumbbell' },
    { name: 'Hack Squat', equipment: 'Machine' },
    { name: 'Hip Thrust', equipment: 'Barbell' },
    { name: 'Sumo Squat', equipment: 'Barbell' },
  ],
  Glutes: [
    { name: 'Hip Thrust', equipment: 'Barbell' },
    { name: 'Glute Bridge', equipment: 'Bodyweight' },
    { name: 'Cable Kickback', equipment: 'Cable' },
    { name: 'Romanian Deadlift', equipment: 'Barbell' },
    { name: 'Step-Ups', equipment: 'Dumbbell' },
  ],
  Core: [
    { name: 'Plank', equipment: 'Bodyweight' },
    { name: 'Crunches', equipment: 'Bodyweight' },
    { name: 'Russian Twists', equipment: 'Bodyweight' },
    { name: 'Leg Raises', equipment: 'Bodyweight' },
    { name: 'Ab Wheel Rollout', equipment: 'Other' },
    { name: 'Cable Crunches', equipment: 'Cable' },
    { name: 'Hanging Knee Raises', equipment: 'Bodyweight' },
    { name: 'Mountain Climbers', equipment: 'Bodyweight' },
  ],
  Calves: [
    { name: 'Standing Calf Raise', equipment: 'Machine' },
    { name: 'Seated Calf Raise', equipment: 'Machine' },
    { name: 'Donkey Calf Raise', equipment: 'Machine' },
    { name: 'Single-Leg Calf Raise', equipment: 'Bodyweight' },
  ],
};

interface LogSet { setNumber: number; weight: number; reps: number }
interface LogExercise { exerciseId: number; exerciseName: string; muscle: string; sets: LogSet[] }

// ─── Log Past Workout Sheet ───────────────────────────────────
function LogWorkoutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { track } = useAnalytics();
  const [step, setStep] = useState<'setup' | 'exercises'>('setup');
  const [date, setDate] = useState(todayStr());
  const [workoutName, setWorkoutName] = useState('');
  const [selectedMuscles, setSelectedMuscles] = useState<string[]>([]);
  const [logExercises, setLogExercises] = useState<LogExercise[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [openMuscle, setOpenMuscle] = useState<string | null>(null);
  const [customName, setCustomName] = useState('');

  const reset = () => {
    setStep('setup'); setDate(todayStr()); setWorkoutName('');
    setSelectedMuscles([]); setLogExercises([]); setOpenMuscle(null); setCustomName('');
  };

  const handleClose = () => { reset(); onClose(); };

  const toggleMuscle = (m: string) =>
    setSelectedMuscles(prev => prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m]);

  const addExercise = (exerciseName: string, muscle: string) => {
    if (logExercises.some(e => e.exerciseName === exerciseName)) { toast.error('Already added'); return; }
    const id = Date.now(); // local-only id for keying
    setLogExercises(prev => [...prev, { exerciseId: id, exerciseName, muscle, sets: [{ setNumber: 1, weight: 0, reps: 8 }] }]);
    setOpenMuscle(null);
  };

  const removeExercise = (exerciseId: number) =>
    setLogExercises(prev => prev.filter(e => e.exerciseId !== exerciseId));

  const addSet = (exerciseId: number) =>
    setLogExercises(prev => prev.map(e => {
      if (e.exerciseId !== exerciseId) return e;
      const last = e.sets[e.sets.length - 1];
      return { ...e, sets: [...e.sets, { setNumber: e.sets.length + 1, weight: last?.weight ?? 0, reps: last?.reps ?? 8 }] };
    }));

  const removeSet = (exerciseId: number, setNumber: number) =>
    setLogExercises(prev => prev.map(e => {
      if (e.exerciseId !== exerciseId) return e;
      const sets = e.sets.filter(s => s.setNumber !== setNumber).map((s, i) => ({ ...s, setNumber: i + 1 }));
      return { ...e, sets };
    }));

  const updateSet = (exerciseId: number, setNumber: number, field: 'weight' | 'reps', value: number) =>
    setLogExercises(prev => prev.map(e => {
      if (e.exerciseId !== exerciseId) return e;
      return { ...e, sets: e.sets.map(s => s.setNumber === setNumber ? { ...s, [field]: value } : s) };
    }));

  const save = async () => {
    if (logExercises.length === 0) { toast.error('Add at least one exercise'); return; }
    setIsSaving(true);
    try {
      const now = new Date().toISOString();
      const workoutId = await db.workouts.add({
        name: workoutName || 'Workout',
        date,
        startedAt: now,
        completedAt: now,
        status: 'completed',
        type: workoutName,
        muscles: selectedMuscles,
        duration: 0,
      });
      await db.workoutSets.bulkAdd(
        logExercises.flatMap(ex =>
          ex.sets.map(s => ({
            workoutId: workoutId as number,
            exerciseId: ex.exerciseId, // local timestamp id — links sets to this session
            setNumber: s.setNumber,
            weight: s.weight,
            reps: s.reps,
            isCompleted: true,
            notes: ex.exerciseName, // store name in notes for display in history
            createdAt: now,
          }))
        )
      );
      track('workout_logged', { exercise_count: logExercises.length, duration_minutes: 0 });
      const totalSets = logExercises.reduce((s, e) => s + e.sets.length, 0);
      toast.success(`${workoutName || 'Workout'} logged! ${logExercises.length} exercises · ${totalSets} sets`);
      handleClose();
    } catch { toast.error('Failed to save workout'); }
    finally { setIsSaving(false); }
  };

  return (
    <BottomSheet open={open} onClose={handleClose} title="Log Workout" snapPoints>
      <div className="flex flex-col gap-4 pb-6">

        {/* ── Step 1: Setup ── */}
        {step === 'setup' && (
          <>
            <Input label="Date" type="date" value={date} max={todayStr()} onChange={e => setDate(e.target.value)} />

            <div>
              <p className="text-xs font-semibold text-content-muted uppercase tracking-widest mb-2">Workout Type</p>
              <div className="grid grid-cols-3 gap-2 mb-2">
                {WORKOUT_TEMPLATES.map(t => (
                  <button key={t} onClick={() => setWorkoutName(t)}
                    className={`py-2 text-xs rounded-input transition-all ${workoutName === t ? 'accent-gradient text-white' : 'glass-1 text-content-secondary hover:glass-2'}`}>
                    {t}
                  </button>
                ))}
              </div>
              <Input value={workoutName} onChange={e => setWorkoutName(e.target.value)} placeholder="Or type a custom name…" />
            </div>

            <div>
              <p className="text-xs font-semibold text-content-muted uppercase tracking-widest mb-2">Muscles Targeted</p>
              <div className="grid grid-cols-3 gap-2">
                {ALL_MUSCLE_GROUPS.map(mg => (
                  <button key={mg.value} onClick={() => toggleMuscle(mg.value)}
                    className={`flex flex-col items-center gap-1 py-3 rounded-card text-xs font-medium transition-all active:scale-95 ${
                      selectedMuscles.includes(mg.value)
                        ? 'accent-gradient text-white'
                        : 'glass-1 text-content-secondary hover:glass-2'
                    }`}>
                    <span className="text-lg">{mg.emoji}</span>
                    <span>{mg.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <Button variant="primary" onClick={() => setStep('exercises')}
              disabled={!workoutName.trim() || selectedMuscles.length === 0} fullWidth>
              Next: Add Exercises →
            </Button>
          </>
        )}

        {/* ── Step 2: Exercises ── */}
        {step === 'exercises' && (
          <>
            {/* Summary header */}
            <div className="glass-1 rounded-card px-3 py-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-content-primary">{workoutName}</span>
              <span className="text-xs text-content-muted">·</span>
              <span className="text-xs text-content-muted">{formatDate(date)}</span>
              {selectedMuscles.map(m => (
                <span key={m} className="text-[10px] px-2 py-0.5 glass-2 rounded-full text-content-secondary">{m}</span>
              ))}
            </div>

            {/* Added exercises */}
            {logExercises.map(ex => (
              <GlassCard key={ex.exerciseId} padding="sm">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <p className="text-sm font-semibold text-content-primary">{ex.exerciseName}</p>
                    <p className="text-[10px] text-content-muted capitalize">{ex.muscle}</p>
                  </div>
                  <button onClick={() => removeExercise(ex.exerciseId)} className="text-content-muted hover:text-danger p-1 transition-colors">
                    <X size={14} />
                  </button>
                </div>

                {/* Column labels */}
                <div className="flex items-center gap-2 px-1 mb-1">
                  <span className="text-[10px] text-content-muted w-6 text-center">Set</span>
                  <span className="text-[10px] text-content-muted w-16 text-center">Weight</span>
                  <span className="text-[10px] text-content-muted w-4" />
                  <span className="text-[10px] text-content-muted w-14 text-center">Reps</span>
                </div>

                {ex.sets.map(s => (
                  <div key={s.setNumber} className="flex items-center gap-2 py-1.5 border-b border-white/[0.04] last:border-0">
                    <span className="text-xs text-content-muted w-6 text-center shrink-0">{s.setNumber}</span>
                    <input type="number" inputMode="decimal"
                      value={s.weight || ''}
                      onChange={e => updateSet(ex.exerciseId, s.setNumber, 'weight', parseFloat(e.target.value) || 0)}
                      className="glass-input rounded-input text-center text-sm font-semibold w-16 h-9 px-1"
                      placeholder="0" aria-label={`Set ${s.setNumber} weight lbs`} />
                    <span className="text-xs text-content-muted">lbs ×</span>
                    <input type="number" inputMode="numeric"
                      value={s.reps || ''}
                      onChange={e => updateSet(ex.exerciseId, s.setNumber, 'reps', parseInt(e.target.value) || 0)}
                      className="glass-input rounded-input text-center text-sm font-semibold w-14 h-9 px-1"
                      placeholder="0" aria-label={`Set ${s.setNumber} reps`} />
                    <span className="text-xs text-content-muted flex-1">reps</span>
                    {ex.sets.length > 1 && (
                      <button onClick={() => removeSet(ex.exerciseId, s.setNumber)}
                        className="text-content-muted hover:text-danger transition-colors p-1">
                        <X size={13} />
                      </button>
                    )}
                  </div>
                ))}

                <button onClick={() => addSet(ex.exerciseId)}
                  className="mt-2 w-full py-1.5 text-xs text-accent hover:bg-accent/5 glass-1 rounded-input transition-colors">
                  + Add Set
                </button>
              </GlassCard>
            ))}

            {/* Exercise picker per muscle */}
            {selectedMuscles.map(muscle => {
              const exs = EXERCISES_BY_MUSCLE[muscle] ?? [];
              const isOpen = openMuscle === muscle;
              return (
                <div key={muscle}>
                  <button onClick={() => setOpenMuscle(isOpen ? null : muscle)}
                    className="w-full flex items-center justify-between px-3 py-2.5 glass-1 rounded-card text-sm font-medium text-content-secondary hover:glass-2 transition-all">
                    <span>+ Add {muscle} exercise</span>
                    {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                  {isOpen && (
                    <div className="mt-1 flex flex-col gap-1 max-h-52 overflow-y-auto">
                      {exs.map(ex => {
                        const added = logExercises.some(e => e.exerciseName === ex.name);
                        return (
                          <button key={ex.name} onClick={() => !added && addExercise(ex.name, muscle)}
                            disabled={added}
                            className={`flex items-center justify-between px-3 py-2.5 rounded-card text-left text-xs transition-all ${
                              added ? 'glass-1 text-content-muted cursor-default opacity-60' : 'glass-1 hover:glass-2 text-content-primary active:scale-[0.98]'
                            }`}>
                            <div>
                              <span className="font-medium">{ex.name}</span>
                              <span className="ml-1.5 text-content-muted">{ex.equipment}</span>
                            </div>
                            {added
                              ? <span className="text-accent text-[10px]">Added ✓</span>
                              : <Plus size={12} className="text-accent shrink-0" />}
                          </button>
                        );
                      })}
                      {/* Custom exercise */}
                      <div className="flex gap-2 pt-1 px-1">
                        <input
                          type="text" value={customName}
                          onChange={e => setCustomName(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter' && customName.trim()) { addExercise(customName.trim(), muscle); setCustomName(''); } }}
                          placeholder="Custom exercise…"
                          className="glass-input rounded-input text-xs flex-1 h-9 px-3"
                        />
                        <button
                          onClick={() => { if (customName.trim()) { addExercise(customName.trim(), muscle); setCustomName(''); } }}
                          className="px-3 h-9 text-xs accent-gradient text-white rounded-input shrink-0">
                          Add
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Session summary */}
            {logExercises.length > 0 && (
              <div className="glass-1 rounded-card px-3 py-2 flex gap-4 text-xs text-content-muted">
                <span><span className="text-content-primary font-semibold">{logExercises.length}</span> exercises</span>
                <span><span className="text-content-primary font-semibold">{logExercises.reduce((s, e) => s + e.sets.length, 0)}</span> sets</span>
                <span><span className="text-content-primary font-semibold">
                  {(logExercises.reduce((s, e) => s + e.sets.reduce((vs, set) => vs + set.weight * set.reps, 0), 0) / 1000).toFixed(1)}k
                </span> lbs vol</span>
              </div>
            )}

            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setStep('setup')}>← Back</Button>
              <Button variant="primary" onClick={save} disabled={isSaving || logExercises.length === 0} fullWidth>
                {isSaving ? 'Saving…' : 'Save Workout'}
              </Button>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  );
}


// ─── Workouts Tab ─────────────────────────────────────────────
function WorkoutsTab() {
  const [isStarting,       setIsStarting]       = useState(false);
  const [isLogOpen,        setIsLogOpen]         = useState(false);
  const [workoutName,      setWorkoutName]       = useState('');
  const [trackingOpen,     setTrackingOpen]      = useState(false);
  const [currentWorkoutId, setCurrentWorkoutId]  = useState<number | null>(null);

  // Show BOTH active and completed workouts — order by date (indexed)
  const allWorkouts = useLiveQuery(
    () => db.workouts.orderBy('date').reverse().limit(21).toArray(),
    [], [],
  );

  const activeWorkout    = allWorkouts?.find(w => w.status === 'active');
  const completedWorkouts = (allWorkouts ?? []).filter(w => w.status === 'completed').slice(0, 20);

  const startWorkout = async () => {
    if (activeWorkout) {
      toast.error('Finish your current workout first.');
      setIsStarting(false);
      return;
    }
    const name = workoutName.trim() || 'Workout';
    const id = await db.workouts.add({
      name, date: todayStr(), startedAt: new Date().toISOString(), status: 'active',
    });
    setWorkoutName('');
    setIsStarting(false);
    setCurrentWorkoutId(id as number);
    setTrackingOpen(true);
  };

  // Use locally-created ID first; fall back to any active workout from DB
  const workoutIdForSheet = currentWorkoutId ?? activeWorkout?.id ?? null;

  return (
    <>
      <div className="flex gap-2 justify-end">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<Edit2 size={14} />}
          onClick={() => setIsLogOpen(true)}
        >
          Log Past
        </Button>
        <Button
          variant="primary"
          size="sm"
          leftIcon={activeWorkout ? <Dumbbell size={14} /> : <Plus size={14} />}
          onClick={() => activeWorkout ? setTrackingOpen(true) : setIsStarting(true)}
        >
          {activeWorkout ? 'Continue Workout' : 'Start Live'}
        </Button>
      </div>

      {/* Active workout banner — appears when a session is in progress */}
      {activeWorkout && (
        <GlassCard variant="accent" className="border-accent/40">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl accent-gradient flex items-center justify-center shrink-0">
              <Dumbbell size={16} className="text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-content-primary">{activeWorkout.name}</p>
              <p className="text-xs text-accent">Session in progress</p>
            </div>
            <Button variant="primary" size="sm" onClick={() => setTrackingOpen(true)}>
              Continue
            </Button>
          </div>
        </GlassCard>
      )}

      {/* Completed workouts history */}
      {!completedWorkouts.length && !activeWorkout ? (
        <EmptyState
          icon={<Dumbbell size={24} />}
          title="No workouts logged yet"
          subtitle="Start a workout to track your exercises and sets"
          action={{ label: 'Start Now', onClick: () => setIsStarting(true) }}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {completedWorkouts.map(w => <WorkoutCard key={w.id} workout={w} />)}
        </div>
      )}

      {/* Personal Records */}
      <PersonalRecordsCard />

      {/* Start workout sheet */}
      <BottomSheet open={isStarting} onClose={() => setIsStarting(false)} title="Start Workout">
        <div className="flex flex-col gap-4">
          <Input
            label="Workout Name"
            value={workoutName}
            onChange={e => setWorkoutName(e.target.value)}
            placeholder="e.g. Push Day"
            autoFocus
          />
          <div className="grid grid-cols-2 gap-2">
            {['Push Day', 'Pull Day', 'Leg Day', 'Full Body', 'Cardio', 'Core'].map(template => (
              <button
                key={template}
                onClick={() => setWorkoutName(template)}
                className={`py-2 text-sm rounded-input transition-all ${workoutName === template ? 'accent-gradient text-white' : 'glass-1 text-content-secondary'}`}
              >
                {template}
              </button>
            ))}
          </div>
          <Button variant="primary" onClick={startWorkout}>Start Session</Button>
        </div>
      </BottomSheet>

      {/* Log past workout sheet */}
      <LogWorkoutSheet open={isLogOpen} onClose={() => setIsLogOpen(false)} />

      {/* Active workout tracking sheet */}
      {workoutIdForSheet && (
        <ActiveWorkoutSheet
          workoutId={workoutIdForSheet}
          open={trackingOpen}
          onClose={() => { setTrackingOpen(false); setCurrentWorkoutId(null); }}
        />
      )}
    </>
  );
}

function WorkoutCard({ workout }: { workout: any }) {
  const [detailOpen, setDetailOpen] = useState(false);
  const sets = useLiveQuery(() => db.workoutSets.where('workoutId').equals(workout.id!).toArray(), [workout.id], []);
  const volume = sets?.reduce((s, set) => s + (set.weight ?? 0) * (set.reps ?? 0), 0) ?? 0;
  const exerciseIds = [...new Set(sets?.map(s => s.exerciseId) ?? [])];

  return (
    <>
      <GlassCard padding="sm" className="cursor-pointer active:scale-[0.98] transition-transform" onClick={() => setDetailOpen(true)}>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-content-primary">{workout.name || 'Workout'}</p>
            <p className="text-xs text-content-muted">{formatDate(workout.date)} · {workout.duration || 0}m · {exerciseIds.length} exercises</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="text-right">
              <p className="text-sm font-bold text-accent">{(volume / 1000).toFixed(1)}k</p>
              <p className="text-[10px] text-content-muted">lbs vol</p>
            </div>
            <ChevronRight size={14} className="text-content-muted shrink-0" />
          </div>
        </div>
      </GlassCard>
      <WorkoutDetailSheet workout={workout} open={detailOpen} onClose={() => setDetailOpen(false)} />
    </>
  );
}

// ─── Workout detail sheet ─────────────────────────────────────
function WorkoutDetailSheet({ workout, open, onClose }: { workout: any; open: boolean; onClose: () => void }) {
  const data = useLiveQuery(async () => {
    if (!workout?.id) return null;
    const sets = await db.workoutSets.where('workoutId').equals(workout.id).toArray();
    const exerciseIds = [...new Set(sets.map(s => s.exerciseId))];
    const exercises = await Promise.all(exerciseIds.map(id => db.exercises.get(id)));
    return {
      exercises: exerciseIds.map((id, i) => ({
        exercise: exercises[i],
        exerciseName: exercises[i]?.name ?? sets.find(s => s.exerciseId === id)?.notes ?? 'Exercise',
        sets: sets
          .filter(s => s.exerciseId === id)
          .sort((a, b) => a.setNumber - b.setNumber),
      })),
      totalSets: sets.length,
    };
  }, [workout?.id], null);

  const muscles: string[] = workout?.muscles ?? [];
  const totalVolume = (data?.exercises ?? []).reduce(
    (sum, { sets }) => sum + sets.reduce((s, set) => s + (set.weight ?? 0) * (set.reps ?? 0), 0), 0
  );

  return (
    <BottomSheet open={open} onClose={onClose} title={workout?.name ?? 'Workout'} snapPoints>
      <div className="flex flex-col gap-4 pb-6">

        {/* Header meta */}
        <div className="glass-1 rounded-card px-3 py-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-content-muted">
          <span>📅 {formatDate(workout?.date)}</span>
          {(workout?.duration ?? 0) > 0 && <span>⏱ {workout.duration}m</span>}
          {data && <span>🏋️ {data.exercises.length} exercises · {data.totalSets} sets</span>}
          {totalVolume > 0 && <span>⚡ {(totalVolume / 1000).toFixed(1)}k lbs vol</span>}
        </div>

        {/* Muscle tags */}
        {muscles.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {muscles.map((m: string) => (
              <span key={m} className="text-[11px] px-2.5 py-1 glass-2 rounded-full text-content-secondary font-medium">{m}</span>
            ))}
          </div>
        )}

        {/* Exercise breakdown */}
        {data === null ? (
          <p className="text-sm text-content-muted text-center py-6">Loading…</p>
        ) : data.exercises.length === 0 ? (
          <p className="text-sm text-content-muted text-center py-6">No exercises recorded</p>
        ) : (
          data.exercises.map(({ exercise, exerciseName, sets }) => {
            const exVol = sets.reduce((s, set) => s + (set.weight ?? 0) * (set.reps ?? 0), 0);
            return (
              <GlassCard key={`${exercise?.id ?? exerciseName}`} padding="sm">
                <div className="flex items-start justify-between mb-2.5">
                  <div>
                    <p className="text-sm font-semibold text-content-primary">{exerciseName}</p>
                    {exercise && <p className="text-[10px] text-content-muted capitalize">{exercise.primaryMuscle} · {exercise.equipment}</p>}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-semibold text-accent">{sets.length} sets</p>
                    {exVol > 0 && <p className="text-[10px] text-content-muted">{exVol.toLocaleString()} lbs</p>}
                  </div>
                </div>

                {/* Column headers */}
                <div className="flex items-center gap-2 px-1 mb-1">
                  <span className="text-[10px] text-content-muted w-6 text-center">Set</span>
                  <span className="text-[10px] text-content-muted w-14 text-center">Weight</span>
                  <span className="text-[10px] text-content-muted w-4" />
                  <span className="text-[10px] text-content-muted">Reps</span>
                </div>

                {sets.map(s => (
                  <div key={s.id} className="flex items-center gap-2 py-1.5 border-b border-white/[0.04] last:border-0">
                    <span className="text-xs text-content-muted w-6 text-center shrink-0">{s.setNumber}</span>
                    <span className="text-sm font-bold text-content-primary w-14 text-center">{s.weight ?? 0}</span>
                    <span className="text-xs text-content-muted">lbs ×</span>
                    <span className="text-sm font-bold text-content-primary">{s.reps ?? 0}</span>
                    <span className="text-xs text-content-muted flex-1">reps</span>
                    {s.isPR && <span className="text-base">🏆</span>}
                  </div>
                ))}
              </GlassCard>
            );
          })
        )}
      </div>
    </BottomSheet>
  );
}

// ─── Set row — inline weight/reps editor ─────────────────────
function SetRow({ set, onDelete }: { set: any; onDelete: () => void }) {
  const [weight, setWeight] = useState(String(set.weight ?? 0));
  const [reps,   setReps]   = useState(String(set.reps   ?? 0));

  const save = () => {
    db.workoutSets.update(set.id!, {
      weight: parseFloat(weight) || 0,
      reps:   parseInt(reps,  10) || 0,
    }).catch(() => {});
  };

  const togglePR = async () => {
    const newPR = !set.isPR;
    await db.workoutSets.update(set.id!, { isPR: newPR });
    if (newPR) toast.success('🏆 PR marked!');
  };

  return (
    <div className="flex items-center gap-2 py-1.5 border-b border-white/[0.04] last:border-0">
      <span className="text-xs text-content-muted w-6 text-center shrink-0">{set.setNumber}</span>
      <input
        type="number" inputMode="decimal"
        value={weight}
        onChange={e => setWeight(e.target.value)}
        onBlur={save}
        className="glass-input rounded-input text-center text-sm font-semibold w-16 h-9 px-1"
        placeholder="0"
        aria-label={`Set ${set.setNumber} weight in lbs`}
      />
      <span className="text-xs text-content-muted">lbs ×</span>
      <input
        type="number" inputMode="numeric"
        value={reps}
        onChange={e => setReps(e.target.value)}
        onBlur={save}
        className="glass-input rounded-input text-center text-sm font-semibold w-14 h-9 px-1"
        placeholder="0"
        aria-label={`Set ${set.setNumber} reps`}
      />
      <span className="text-xs text-content-muted flex-1">reps</span>
      {/* PR toggle */}
      <button
        onClick={togglePR}
        title={set.isPR ? 'Remove PR flag' : 'Mark as personal record'}
        className={`text-sm transition-all ${set.isPR ? 'scale-110' : 'opacity-30 hover:opacity-70'}`}
      >
        🏆
      </button>
      <button
        onClick={onDelete}
        aria-label="Delete set"
        className="text-content-muted hover:text-danger transition-colors p-1"
      >
        <X size={13} />
      </button>
    </div>
  );
}

// ─── Personal Records ─────────────────────────────────────────
function PersonalRecordsCard() {
  const prSets = useLiveQuery(
    () => db.workoutSets.filter(s => !!s.isPR).toArray(),
    [], [],
  );

  const prData = useLiveQuery(async () => {
    if (!prSets?.length) return [];
    // Group by exercise, keep highest weight per exercise
    const byExercise = new Map<number, typeof prSets[0]>();
    for (const s of prSets) {
      const existing = byExercise.get(s.exerciseId);
      if (!existing || (s.weight ?? 0) > (existing.weight ?? 0)) {
        byExercise.set(s.exerciseId, s);
      }
    }
    const exerciseIds = [...byExercise.keys()];
    const exercises   = await Promise.all(exerciseIds.map(id => db.exercises.get(id)));
    return exerciseIds.map((id, i) => ({
      exercise: exercises[i],
      set:      byExercise.get(id)!,
    })).filter(r => !!r.exercise);
  }, [prSets?.length], []);

  if (!(prData ?? []).length) return null;

  return (
    <GlassCard>
      <p className="text-[11px] font-semibold text-content-muted uppercase tracking-widest mb-3">
        🏆 Personal Records
      </p>
      <div className="flex flex-col gap-2">
        {(prData ?? []).map(({ exercise, set }) => (
          <div key={exercise!.id} className="flex items-center justify-between py-1.5 border-b border-white/[0.04] last:border-0">
            <div>
              <p className="text-sm font-medium text-content-primary">{exercise!.name}</p>
              <p className="text-[11px] text-content-muted capitalize">{exercise!.primaryMuscle}</p>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold text-warning">
                {set.weight ?? 0}lbs × {set.reps ?? 0}
              </p>
              <p className="text-[10px] text-content-muted">
                {set.createdAt?.slice(0, 10) ?? '—'}
              </p>
            </div>
          </div>
        ))}
      </div>
    </GlassCard>
  );
}

// ─── Exercise picker ──────────────────────────────────────────
function ExercisePickerSheet({
  workoutId, open, onClose,
}: { workoutId: number; open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');

  const exercises = useLiveQuery(
    () => query.length >= 1
      ? db.exercises.filter(e => e.name.toLowerCase().includes(query.toLowerCase())).toArray()
      : db.exercises.toArray().then(arr =>
          arr.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 30),
        ),
    [query], [],
  );

  const addExercise = async (exerciseId: number) => {
    const existing = await db.workoutSets
      .where('workoutId').equals(workoutId)
      .filter(s => s.exerciseId === exerciseId)
      .count();
    if (existing > 0) { toast.error('Exercise already in this workout'); return; }
    await db.workoutSets.add({
      workoutId, exerciseId,
      setNumber: 1, weight: 0, reps: 8,
      isCompleted: false,
      createdAt: new Date().toISOString(),
    });
    setQuery('');
    onClose();
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Add Exercise" snapPoints>
      <div className="flex flex-col gap-3">
        <Input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search exercises (bench press, squat…)"
          autoFocus
        />
        <div className="flex flex-col gap-1 overflow-y-auto" style={{ maxHeight: '55dvh' }}>
          {(exercises ?? []).length === 0 && query.length > 0 && (
            <p className="text-sm text-content-muted text-center py-6">No exercises found</p>
          )}
          {(exercises ?? []).map(ex => (
            <button
              key={ex.id}
              onClick={() => addExercise(ex.id!)}
              className="flex items-center gap-3 p-3 glass-1 hover:glass-2 rounded-card text-left transition-all active:scale-[0.98]"
            >
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-content-primary">{ex.name}</p>
                <p className="text-[11px] text-content-muted capitalize">
                  {ex.primaryMuscle} · {ex.type}
                </p>
              </div>
              <Plus size={14} className="text-accent shrink-0" />
            </button>
          ))}
        </div>
      </div>
    </BottomSheet>
  );
}

// ─── Active workout tracking sheet ───────────────────────────
function ActiveWorkoutSheet({
  workoutId, open, onClose,
}: { workoutId: number; open: boolean; onClose: () => void }) {
  const { track } = useAnalytics();
  const [pickerOpen,    setPickerOpen]    = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [elapsed,       setElapsed]       = useState(0);

  const data = useLiveQuery(async () => {
    const workout = await db.workouts.get(workoutId);
    if (!workout) return null;
    const sets        = await db.workoutSets.where('workoutId').equals(workoutId).toArray();
    const exerciseIds = [...new Set(sets.map(s => s.exerciseId))];
    const exRecords   = await Promise.all(exerciseIds.map(id => db.exercises.get(id)));
    return {
      workout,
      exercises: exerciseIds.map((id, i) => ({
        exercise: exRecords[i],
        sets: sets
          .filter(s => s.exerciseId === id)
          .sort((a, b) => a.setNumber - b.setNumber),
      })).filter(g => !!g.exercise),
    };
  }, [workoutId], null);

  // Live timer
  useInterval(() => {
    if (data?.workout?.startedAt) {
      setElapsed(Math.floor(
        (Date.now() - new Date(data.workout.startedAt).getTime()) / 1000,
      ));
    }
  }, 1000);

  const addSet = async (exerciseId: number) => {
    const existing = await db.workoutSets
      .where('workoutId').equals(workoutId)
      .filter(s => s.exerciseId === exerciseId)
      .toArray();
    const last = existing[existing.length - 1];
    await db.workoutSets.add({
      workoutId, exerciseId,
      setNumber:   existing.length + 1,
      weight:      last?.weight ?? 0,
      reps:        last?.reps   ?? 8,
      isCompleted: false,
      createdAt:   new Date().toISOString(),
    });
  };

  const deleteSet = async (setId: number, exerciseId: number) => {
    await db.workoutSets.delete(setId);
    // Renumber remaining sets for this exercise
    const remaining = (await db.workoutSets
      .where('workoutId').equals(workoutId)
      .filter(s => s.exerciseId === exerciseId)
      .toArray())
      .sort((a, b) => a.setNumber - b.setNumber);
    await Promise.all(
      remaining.map((s, i) => db.workoutSets.update(s.id!, { setNumber: i + 1 })),
    );
  };

  const completeWorkout = async () => {
    const duration      = Math.round(
      (Date.now() - new Date(data!.workout.startedAt!).getTime()) / 60000,
    );
    const exerciseCount = data!.exercises.length;
    await db.workouts.update(workoutId, {
      status: 'completed', completedAt: new Date().toISOString(), duration,
    });
    track('workout_logged', { exercise_count: exerciseCount, duration_minutes: duration });
    // Auto-complete workout/exercise habits
    const habitsDone = await autoCompleteHabits('workout');
    const msg = habitsDone.length > 0 ? ` · auto-marked: ${habitsDone.join(', ')}` : '';
    toast.success(`${data!.workout.name} complete! ${duration}m · ${data!.exercises.flatMap(e => e.sets).length} sets${msg}`);
    onClose();
  };

  const cancelWorkout = async () => {
    const sets = await db.workoutSets.where('workoutId').equals(workoutId).toArray();
    const ids  = sets.map(s => s.id).filter((id): id is number => id !== undefined);
    if (ids.length) await db.workoutSets.bulkDelete(ids);
    await db.workouts.delete(workoutId);
    setConfirmCancel(false);
    onClose();
  };

  function formatTime(s: number): string {
    const h   = Math.floor(s / 3600);
    const m   = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
    return `${m}:${String(sec).padStart(2,'0')}`;
  }

  return (
    <>
      <BottomSheet open={open} onClose={onClose} title="" hideClose snapPoints>
        <div className="flex flex-col gap-3">

          {/* Header: name + live timer + cancel link */}
          <div className="flex items-start justify-between">
            <div>
              <p className="text-base font-bold text-content-primary">
                {data?.workout.name ?? 'Workout'}
              </p>
              <p className="text-2xl font-mono font-semibold text-accent mt-0.5">
                {formatTime(elapsed)}
              </p>
            </div>
            <button
              onClick={() => setConfirmCancel(true)}
              className="text-xs text-content-muted hover:text-danger transition-colors mt-1"
            >
              Cancel session
            </button>
          </div>

          {/* Exercises + sets */}
          {(data?.exercises ?? []).map(({ exercise, sets }) => (
            <GlassCard key={exercise!.id} padding="sm">
              <div className="mb-2">
                <p className="text-sm font-semibold text-content-primary">{exercise!.name}</p>
                <p className="text-[10px] text-content-muted capitalize">
                  {exercise!.primaryMuscle} · {exercise!.equipment}
                </p>
              </div>

              <div className="flex flex-col">
                {sets.map(set => (
                  <SetRow
                    key={set.id}
                    set={set}
                    onDelete={() => set.id !== undefined && deleteSet(set.id, exercise!.id!)}
                  />
                ))}
              </div>

              <button
                onClick={() => addSet(exercise!.id!)}
                className="mt-2 w-full py-1.5 text-xs text-accent hover:bg-accent/5 glass-1 rounded-input transition-colors"
              >
                + Add Set
              </button>
            </GlassCard>
          ))}

          {/* Add exercise button */}
          <button
            onClick={() => setPickerOpen(true)}
            className="flex items-center justify-center gap-2 py-3.5 glass-1 hover:glass-2 rounded-card border border-dashed border-white/[0.1] text-content-muted hover:text-content-secondary transition-all"
          >
            <Plus size={16} />
            <span className="text-sm font-medium">Add Exercise</span>
          </button>

          {/* Complete */}
          <Button variant="primary" onClick={completeWorkout} fullWidth>
            ✓ Complete Workout
          </Button>
        </div>
      </BottomSheet>

      <ExercisePickerSheet
        workoutId={workoutId}
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
      />

      <Modal open={confirmCancel} onClose={() => setConfirmCancel(false)} title="Cancel Workout?" size="sm">
        <p className="text-sm text-content-secondary mb-4">
          All exercises and sets from this session will be deleted.
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" fullWidth onClick={() => setConfirmCancel(false)}>Keep Going</Button>
          <Button variant="danger" fullWidth onClick={cancelWorkout}>Cancel Workout</Button>
        </div>
      </Modal>
    </>
  );
}

// ─── Nutrition Tab ────────────────────────────────────────────
function NutritionTab() {
  const [date, setDate] = useState(todayStr());
  const [isAddingFood, setIsAddingFood] = useState(false);
  const [foodName, setFoodName] = useState('');
  const [calories, setCalories] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const { track } = useAnalytics();
  const [meal, setMeal] = useState<'breakfast' | 'lunch' | 'dinner' | 'snacks'>('breakfast');
  const [caloriesManuallyEdited, setCaloriesManuallyEdited] = useState(false);

  const [calorieTarget] = useSetting('calorieTarget', 2200);
  const [proteinTarget] = useSetting('proteinTarget', 150);
  const [carbTarget] = useSetting('carbTarget', 220);
  const [fatTarget] = useSetting('fatTarget', 70);
  const [waterTarget] = useSetting('waterTarget', 2500);

  // Auto-calculate calories from macros (protein × 4 + carbs × 4 + fat × 9)
  // Only auto-fills when macros are entered and user hasn't manually overridden calories
  useEffect(() => {
    if (caloriesManuallyEdited) return;
    const p = parseFloat(protein) || 0;
    const c = parseFloat(carbs) || 0;
    const f = parseFloat(fat) || 0;
    if (p > 0 || c > 0 || f > 0) {
      setCalories(String(Math.round(p * 4 + c * 4 + f * 9)));
    }
  }, [protein, carbs, fat, caloriesManuallyEdited]);

  const log = useLiveQuery(() => db.nutritionLogs.where('date').equals(date).first(), [date]);

  const allFoods = log?.meals.flatMap(m => m.foods) ?? [];
  const totalCal = allFoods.reduce((s, f) => s + f.calories, 0);
  const totalProtein = allFoods.reduce((s, f) => s + f.protein, 0);
  const totalCarbs = allFoods.reduce((s, f) => s + f.carbs, 0);
  const totalFat = allFoods.reduce((s, f) => s + f.fat, 0);
  const water = log?.waterMl ?? 0;

  const addWater = async (ml: number) => {
    const now = new Date().toISOString();
    if (!log?.id) {
      await db.nutritionLogs.add({ date, meals: [], waterMl: ml, createdAt: now, updatedAt: now });
    } else {
      await db.nutritionLogs.update(log.id, { waterMl: (log.waterMl ?? 0) + ml, updatedAt: now });
    }
    // Auto-complete water/hydration habits
    const done = await autoCompleteHabits('water');
    if (done.length) toast.success(`+${ml}ml · habit${done.length > 1 ? 's' : ''} done: ${done.join(', ')}`);
  };

  const addFood = async () => {
    if (!foodName.trim() || !calories) return;
    const foodEntry = {
      id: Math.random().toString(36).slice(2),
      customName: foodName,
      calories: parseFloat(calories) || 0,
      protein: parseFloat(protein) || 0,
      carbs: parseFloat(carbs) || 0,
      fat: parseFloat(fat) || 0,
      amount: 1, unit: 'serving',
    };
    const now = new Date().toISOString();
    if (!log?.id) {
      await db.nutritionLogs.add({
        date,
        meals: [{ id: Math.random().toString(36).slice(2), name: meal, foods: [foodEntry] }],
        waterMl: 0, createdAt: now, updatedAt: now,
      });
    } else {
      const existingMeal = log.meals.find(m => m.name === meal);
      let meals = log.meals;
      if (existingMeal) {
        meals = meals.map(m => m.name === meal ? { ...m, foods: [...m.foods, foodEntry] } : m);
      } else {
        meals = [...meals, { id: Math.random().toString(36).slice(2), name: meal, foods: [foodEntry] }];
      }
      await db.nutritionLogs.update(log.id, { meals, updatedAt: now });
    }
    track('nutrition_logged', { meal_name: meal });
    toast.success('Food logged!');
    // Auto-complete nutrition/diet habits
    autoCompleteHabits('nutrition').then(done => {
      if (done.length) toast.success(`Habit${done.length > 1 ? 's' : ''} auto-done: ${done.join(', ')}`);
    });
    setFoodName(''); setCalories(''); setProtein(''); setCarbs(''); setFat('');
    setCaloriesManuallyEdited(false);
    setIsAddingFood(false);
  };

  const macros = [
    { label: 'Calories', value: Math.round(totalCal), target: calorieTarget, unit: 'kcal', color: '#f59e0b' },
    { label: 'Protein', value: Math.round(totalProtein), target: proteinTarget, unit: 'g', color: '#22c55e' },
    { label: 'Carbs', value: Math.round(totalCarbs), target: carbTarget, unit: 'g', color: '#3b82f6' },
    { label: 'Fat', value: Math.round(totalFat), target: fatTarget, unit: 'g', color: '#f97316' },
  ];

  return (
    <>
      <div className="flex items-center justify-between">
        <Input type="date" value={date} onChange={e => setDate(e.target.value)} wrapperClassName="flex-1 mr-3" />
        <Button variant="primary" size="sm" leftIcon={<Plus size={14} />} onClick={() => setIsAddingFood(true)}>Log Food</Button>
      </div>

      {/* Macro rings */}
      <GlassCard>
        <div className="grid grid-cols-2 gap-3">
          {macros.map(m => (
            <div key={m.label} className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-xs text-content-muted">{m.label}</span>
                <span className="text-xs font-semibold" style={{ color: m.color }}>{m.value}/{m.target}{m.unit}</span>
              </div>
              <ProgressBar value={m.value} max={m.target} color="custom" customColor={m.color} size="sm" />
            </div>
          ))}
        </div>
      </GlassCard>

      {/* Water tracker */}
      <GlassCard>
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-semibold text-content-muted uppercase tracking-wide">Water</p>
          <span className="text-xs text-content-secondary">{water}ml / {waterTarget}ml</span>
        </div>
        <ProgressBar value={water} max={waterTarget} color="info" size="md" className="mb-3" />
        <div className="flex gap-2">
          {[250, 500].map(ml => (
            <Button key={ml} variant="secondary" size="sm" onClick={() => addWater(ml)}>+{ml}ml</Button>
          ))}
        </div>
      </GlassCard>

      {/* Meals */}
      {(['breakfast', 'lunch', 'dinner', 'snacks'] as const).map(mealName => {
        const mealFoods = log?.meals.find(m => m.name === mealName)?.foods ?? [];
        if (!mealFoods.length) return null;
        return (
          <GlassCard key={mealName}>
            <p className="text-xs font-semibold text-content-muted uppercase tracking-wide mb-2 capitalize">{mealName}</p>
            {mealFoods.map((f, i) => (
              <div key={i} className="flex items-center justify-between py-1.5 border-b border-white/[0.04] last:border-0">
                <p className="text-sm text-content-primary">{f.customName}</p>
                <p className="text-xs text-content-muted">{Math.round(f.calories)} kcal · {Math.round(f.protein)}g P</p>
              </div>
            ))}
          </GlassCard>
        );
      })}

      <BottomSheet open={isAddingFood} onClose={() => setIsAddingFood(false)} title="Log Food">
        <div className="flex flex-col gap-3">
          <Select label="Meal" value={meal} onChange={e => setMeal(e.target.value as any)} options={[
            { value: 'breakfast', label: 'Breakfast' }, { value: 'lunch', label: 'Lunch' },
            { value: 'dinner', label: 'Dinner' }, { value: 'snacks', label: 'Snacks' },
          ]} />
          <Input label="Food Name *" value={foodName} onChange={e => setFoodName(e.target.value)} placeholder="e.g. Chicken breast 100g" autoFocus />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Calories *" type="number" inputMode="decimal" value={calories}
            onChange={e => { setCaloriesManuallyEdited(true); setCalories(e.target.value); }}
            placeholder="Auto-calculated from macros" />
            <Input label="Protein (g)" type="number" inputMode="decimal" value={protein} onChange={e => setProtein(e.target.value)} placeholder="0" />
            <Input label="Carbs (g)" type="number" inputMode="decimal" value={carbs} onChange={e => setCarbs(e.target.value)} placeholder="0" />
            <Input label="Fat (g)" type="number" inputMode="decimal" value={fat} onChange={e => setFat(e.target.value)} placeholder="0" />
          </div>
          <Button variant="primary" onClick={addFood} disabled={!foodName.trim() || !calories}>Log Food</Button>
        </div>
      </BottomSheet>
    </>
  );
}

// ─── Analytics Tab ────────────────────────────────────────────
function AnalyticsTab() {
  const measurements = useLiveQuery(() => db.bodyMeasurements.where('type').equals('weight').sortBy('date'), [], []);
  const workouts = useLiveQuery(() => db.workouts.where('status').equals('completed').toArray(), [], []);
  const nutritionLogs = useLiveQuery(() => db.nutritionLogs.orderBy('date').reverse().limit(14).toArray(), [], []);

  const weightChartData = (measurements ?? []).slice(-30).map(m => ({
    date: dateFmt(parseISO(m.date), 'dd/MM'),
    weight: m.value,
  }));

  const workoutFreqData = (() => {
    const data: { week: string; count: number }[] = [];
    for (let w = 7; w >= 0; w--) {
      const start = dateFmt(subDays(new Date(), w * 7), 'yyyy-MM-dd');
      const end = dateFmt(subDays(new Date(), w * 7 - 7), 'yyyy-MM-dd');
      const count = workouts?.filter(wk => wk.date >= start && wk.date < end).length ?? 0;
      data.push({ week: `W-${w}`, count });
    }
    return data.slice(-8);
  })();

  const calData = (nutritionLogs ?? []).reverse().map(log => ({
    date: dateFmt(parseISO(log.date), 'dd/MM'),
    calories: Math.round(log.meals.flatMap(m => m.foods).reduce((s, f) => s + f.calories, 0)),
  }));

  return (
    <div className="flex flex-col gap-3">
      <GlassCard padding="sm">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div><p className="text-lg font-bold text-accent">{workouts?.filter(w => w.date >= getDaysAgo(30)).length ?? 0}</p><p className="text-[10px] text-content-muted">workouts (30d)</p></div>
          <div><p className="text-lg font-bold text-success">{measurements?.length ?? 0}</p><p className="text-[10px] text-content-muted">body logs</p></div>
          <div><p className="text-lg font-bold text-warning">{nutritionLogs?.length ?? 0}</p><p className="text-[10px] text-content-muted">nutrition days</p></div>
        </div>
      </GlassCard>

      {weightChartData.length > 1 && (
        <GlassCard>
          <p className="text-[11px] font-semibold text-content-muted uppercase tracking-widest mb-3">Weight Trend (30 days)</p>
          <ResponsiveContainer width="100%" height={140}>
            <LineChart data={weightChartData}>
              <XAxis dataKey="date" tick={{ fill: '#606080', fontSize: 9 }} axisLine={false} tickLine={false} />
              <Tooltip content={<GlassTooltip />} />
              <Line type="monotone" dataKey="weight" stroke="#7c3aed" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </GlassCard>
      )}

      {workoutFreqData.some(d => d.count > 0) && (
        <GlassCard>
          <p className="text-[11px] font-semibold text-content-muted uppercase tracking-widest mb-3">Workout Frequency</p>
          <ResponsiveContainer width="100%" height={120}>
            <BarChart data={workoutFreqData}>
              <XAxis dataKey="week" tick={{ fill: '#606080', fontSize: 9 }} axisLine={false} tickLine={false} />
              <Tooltip content={<GlassTooltip />} />
              <Bar dataKey="count" fill="#7c3aed" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </GlassCard>
      )}

      {calData.length > 1 && (
        <GlassCard>
          <p className="text-[11px] font-semibold text-content-muted uppercase tracking-widest mb-3">Calorie Consistency</p>
          <ResponsiveContainer width="100%" height={120}>
            <BarChart data={calData}>
              <XAxis dataKey="date" tick={{ fill: '#606080', fontSize: 9 }} axisLine={false} tickLine={false} />
              <Tooltip content={<GlassTooltip />} />
              <Bar dataKey="calories" fill="#f59e0b" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </GlassCard>
      )}
    </div>
  );
}

function formatNumber(v: number): string {
  return v % 1 === 0 ? `${v}` : v.toFixed(1);
}
