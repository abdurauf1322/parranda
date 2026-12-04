import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Modal,
  Alert,
  ActivityIndicator,
  Image,
} from 'react-native';
import {
  Egg,
  Scale,
  AlertTriangle,
  CheckCircle2,
  Camera,
  Edit2,
  Plus,
  Send,
  History,
} from 'lucide-react-native';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import { CameraCaptureModal } from '../components/CameraCaptureModal';
import { TuxumSummary } from '../types';
import { COLORS, CARD_SHADOW } from '../theme';

const DEFAULT_COOPS = ['1-sex', '2-sex', '3-sex'];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toDona(fleyka: number): number {
  return Math.round(fleyka * 30);
}

function parseNum(s: string): number {
  const cleaned = s.replace(',', '.').trim();
  const v = parseFloat(cleaned);
  return Number.isFinite(v) ? v : 0;
}

interface TuxumchiScreenProps {
  /** Manager/Direktor can embed or open dispatch plan modal */
  onRefreshParent?: () => void;
}

export const TuxumchiScreen: React.FC<TuxumchiScreenProps> = ({ onRefreshParent }) => {
  const { user } = useAuth();
  const { showAlert } = useDialog();
  const isManager = user?.role === 'direktor' || user?.role === 'ish_boshqaruvchi';

  const [summary, setSummary] = useState<TuxumSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingCoop, setSavingCoop] = useState(false);
  const [savingWeight, setSavingWeight] = useState(false);

  // Coops & selected coop
  const [coops, setCoops] = useState<string[]>(DEFAULT_COOPS);
  const [selectedCoop, setSelectedCoop] = useState<string>('1-sex');
  const [newCoopModal, setNewCoopModal] = useState(false);
  const [newCoopName, setNewCoopName] = useState('');

  // Per-coop calculator fields (in Fleyka)
  const [yesterdayRem, setYesterdayRem] = useState('0');
  const [womenCounted, setWomenCounted] = useState('');
  const [dispatched, setDispatched] = useState('');
  const [remaining, setRemaining] = useState('');
  const [broken, setBroken] = useState('');

  // Manager dispatch plan modal
  const [planModal, setPlanModal] = useState(false);
  const [planTargetInput, setPlanTargetInput] = useState('');
  const [planNotesInput, setPlanNotesInput] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  // Weight tracker (10 fleyka birga o'lchanadi + katta tuxumlar alohida)
  const [weightCoop, setWeightCoop] = useState('1-sex');
  const [eggType, setEggType] = useState<'oddiy' | 'katta'>('oddiy');
  const [batchFleykaCount, setBatchFleykaCount] = useState('10');
  const [batchKg, setBatchKg] = useState('');
  const [weightNotes, setWeightNotes] = useState('');
  const [weightPhoto, setWeightPhoto] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);

  const loadSummary = useCallback(async () => {
    try {
      const res = await api.get<TuxumSummary>('/api/tuxum/summary');
      const data = res.data;
      setSummary(data);

      // Merge any custom coops from DB records
      const dbCoops = (data.records || []).map((r) => r.coopName);
      const merged = Array.from(new Set([...DEFAULT_COOPS, ...dbCoops]));
      setCoops(merged);
    } catch (e) {
      console.warn('Tuxum summary yuklashda xatolik:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  // Populate coop calculator fields whenever selectedCoop or summary changes
  useEffect(() => {
    if (!summary) return;
    const existing = summary.records.find((r) => r.coopName === selectedCoop);
    if (existing) {
      setYesterdayRem(String(existing.yesterdayRemainingFleyka));
      setWomenCounted(String(existing.womenCountedFleyka));
      setDispatched(String(existing.dispatchedFleyka));
      setRemaining(String(existing.remainingFleyka));
      setBroken(String(existing.brokenFleyka));
    } else {
      const yest = summary.yesterdayByCoop?.[selectedCoop] ?? 0;
      setYesterdayRem(String(yest));
      setWomenCounted('');
      setDispatched('');
      setRemaining('');
      setBroken('0');
    }
  }, [selectedCoop, summary]);

  // Live coop reconciliation calculation
  const womenVal = parseNum(womenCounted);
  const dispatchedVal = parseNum(dispatched);
  const remainingVal = parseNum(remaining);
  const brokenVal = parseNum(broken);
  const calculatedTotal = round2(dispatchedVal + remainingVal + brokenVal);
  const diffFleyka = round2(calculatedTotal - womenVal);
  const isBalanced = Math.abs(diffFleyka) < 0.01;
  const diffDona = toDona(diffFleyka);

  const handleSavePlan = async () => {
    const val = parseNum(planTargetInput);
    if (val <= 0) {
      showAlert('Diqqat', 'Bugungi fleyka rejasini kiriting', 'warning');
      return;
    }
    setSavingPlan(true);
    try {
      await api.post('/api/tuxum/plan', {
        targetFleyka: val,
        assignedByName: user?.fullName || 'Ish boshqaruvchi',
        notes: planNotesInput.trim() || undefined,
      });
      setPlanModal(false);
      await loadSummary();
      onRefreshParent?.();
      showAlert('Saqlandi', 'Bugungi fleyka rejasi saqlandi va @tuxumchi ga xabar yuborildi.', 'success');
    } catch {
      showAlert('Xatolik', 'Rejani saqlashda xatolik yuz berdi', 'danger');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleSaveCoopRecord = async () => {
    setSavingCoop(true);
    try {
      await api.post('/api/tuxum/coop-record', {
        coopName: selectedCoop,
        yesterdayRemainingFleyka: parseNum(yesterdayRem),
        womenCountedFleyka: womenVal,
        dispatchedFleyka: dispatchedVal,
        remainingFleyka: remainingVal,
        brokenFleyka: brokenVal,
        submittedByName: user?.fullName || 'Tuxumchi',
      });
      await loadSummary();
      onRefreshParent?.();
      showAlert(
        'Saqlandi',
        `${selectedCoop} hisoboti saqlandi va rahbariyatga yuborildi.`,
        'success'
      );
    } catch {
      showAlert('Xatolik', 'Sex hisobotini saqlab bo‘lmadi', 'danger');
    } finally {
      setSavingCoop(false);
    }
  };

  const batchKgVal = parseNum(batchKg);
  const batchCountVal = parseNum(batchFleykaCount) > 0 ? parseNum(batchFleykaCount) : 10;
  const computedOneFleykaKg = batchKgVal > 0 ? round2(batchKgVal / batchCountVal) : 0;
  const computedOneEggGrams =
    batchKgVal > 0 ? Math.round(((batchKgVal * 1000) / (batchCountVal * 30)) * 10) / 10 : 0;

  const handleSaveWeight = async () => {
    if (batchKgVal <= 0) {
      showAlert('Diqqat', 'Tarozi og‘irligini (kg) kiriting', 'warning');
      return;
    }
    setSavingWeight(true);
    try {
      await api.post('/api/tuxum/weight', {
        coopName: weightCoop,
        eggType,
        batchFleykaCount: batchCountVal,
        batchKg: batchKgVal,
        photoUrl: weightPhoto || undefined,
        measuredByName: user?.fullName || 'Tuxumchi',
        notes: weightNotes.trim() || undefined,
      });
      setBatchKg('');
      setWeightNotes('');
      setWeightPhoto(null);
      await loadSummary();
      showAlert('Yuborildi', 'Tuxum vazni saqlandi va Menejer/Direktorga xabar yuborildi.', 'success');
    } catch {
      showAlert('Xatolik', 'Vaznni saqlashda xatolik yuz berdi', 'danger');
    } finally {
      setSavingWeight(false);
    }
  };

  const handleAddCoop = () => {
    const clean = newCoopName.trim();
    if (!clean) return;
    if (!coops.includes(clean)) {
      setCoops([...coops, clean]);
    }
    setSelectedCoop(clean);
    setNewCoopName('');
    setNewCoopModal(false);
  };

  if (loading) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={COLORS.amber} />
        <Text style={styles.loadingText}>Tuxum hisoboti yuklanmoqda...</Text>
      </View>
    );
  }

  const plan = summary?.plan;
  const totals = summary?.totals;

  return (
    <View style={{ gap: 14 }}>
      {/* 1. MANAGER DISPATCH PLAN HERO CARD */}
      <View style={[styles.heroCard, CARD_SHADOW]}>
        <View style={styles.heroHeader}>
          <View style={styles.heroBadge}>
            <Egg size={16} color="#090E1A" />
            <Text style={styles.heroBadgeText}>BUGUNGI MENEJER REJASI (1 fleyka = 30 dona)</Text>
          </View>
          {isManager && (
            <TouchableOpacity
              style={styles.editPlanBtn}
              onPress={() => {
                setPlanTargetInput(plan ? String(plan.targetFleyka) : '');
                setPlanNotesInput(plan?.notes || '');
                setPlanModal(true);
              }}
            >
              <Edit2 size={13} color={COLORS.amber} />
              <Text style={styles.editPlanText}>{plan ? 'Tahrirlash' : 'Reja qo‘yish'}</Text>
            </TouchableOpacity>
          )}
        </View>

        {plan ? (
          <View>
            <Text style={styles.heroMainVal}>
              {plan.targetFleyka} <Text style={styles.heroUnit}>fleyka</Text>
            </Text>
            <Text style={styles.heroSubVal}>
              = {plan.targetDona.toLocaleString()} dona tuxum jo‘natilishi kerak
            </Text>
            <Text style={styles.heroMeta}>
              Mas’ul: {plan.assignedByName}
              {plan.notes ? ` • ${plan.notes}` : ''}
            </Text>
          </View>
        ) : (
          <View>
            <Text style={styles.heroEmpty}>Bugungi jo‘natish rejasi hali belgilanmagan</Text>
            <Text style={styles.heroSubVal}>
              Ish boshqaruvchi yoki Direktor fleyka rejasini kiritsa shu yerda ko‘rinadi
            </Text>
          </View>
        )}
      </View>

      {/* 2. 2-3 DAY EGG WEIGHT REMINDER BANNER */}
      {summary?.weightReminderDue && (
        <View style={[styles.reminderBanner, CARD_SHADOW]}>
          <AlertTriangle size={22} color="#090E1A" />
          <View style={{ flex: 1 }}>
            <Text style={styles.reminderTitle}>Tuxumni tortib vaznini o‘lchash vaqti keldi!</Text>
            <Text style={styles.reminderSub}>
              {summary.daysSinceLastWeight >= 999
                ? 'Hali birorta ham vazn o‘lchovi kiritilmagan.'
                : `Oxirgi o‘lchovdan ${summary.daysSinceLastWeight} kun o‘tdi (har 2–3 kunda bir marta).`}
            </Text>
          </View>
        </View>
      )}

      {/* 3. DAILY EGG BALANCE & LIVE STOCK TRACKER (IN FLEYKA) */}
      <View style={[styles.sectionCard, CARD_SHADOW]}>
        <Text style={styles.sectionTitle}>KUNLIK TUXUM BALANSI (FLEYKA)</Text>
        <View style={styles.balanceGrid}>
          <View style={styles.balanceBox}>
            <Text style={styles.balanceLabel}>Kecha qolgan</Text>
            <Text style={styles.balanceVal}>{totals?.yesterdayRemainingFleyka ?? 0} fl</Text>
            <Text style={styles.balanceDona}>= {toDona(totals?.yesterdayRemainingFleyka ?? 0).toLocaleString()} dona</Text>
          </View>
          <View style={styles.balanceBox}>
            <Text style={styles.balanceLabel}>Bugun yig‘ilgan</Text>
            <Text style={[styles.balanceVal, { color: COLORS.primary }]}>
              {totals?.womenCountedFleyka ?? 0} fl
            </Text>
            <Text style={styles.balanceDona}>= {toDona(totals?.womenCountedFleyka ?? 0).toLocaleString()} dona</Text>
          </View>
          <View style={styles.balanceBox}>
            <Text style={styles.balanceLabel}>Bugun ketgan</Text>
            <Text style={[styles.balanceVal, { color: COLORS.sky }]}>
              {totals?.dispatchedFleyka ?? 0} fl
            </Text>
            <Text style={styles.balanceDona}>= {toDona(totals?.dispatchedFleyka ?? 0).toLocaleString()} dona</Text>
          </View>
          <View style={styles.balanceBox}>
            <Text style={styles.balanceLabel}>Singan tuxum</Text>
            <Text style={[styles.balanceVal, { color: COLORS.danger }]}>
              {totals?.brokenFleyka ?? 0} fl
            </Text>
            <Text style={styles.balanceDona}>= {toDona(totals?.brokenFleyka ?? 0).toLocaleString()} dona</Text>
          </View>
        </View>

        <View style={styles.closingBox}>
          <View>
            <Text style={styles.closingLabel}>Bugun qolgan (ertaga o‘tuvchi qoldiq)</Text>
            <Text style={styles.balanceDona}>
              = {toDona(totals?.remainingFleyka ?? 0).toLocaleString()} dona
            </Text>
          </View>
          <Text style={styles.closingVal}>{totals?.remainingFleyka ?? 0} fleyka</Text>
        </View>
      </View>

      {/* 4. PER-COOP AUTOMATED EGG RECONCILIATION CALCULATOR */}
      <View style={[styles.sectionCard, CARD_SHADOW]}>
        <View style={styles.secHeaderRow}>
          <Text style={styles.sectionTitle}>SEXLAR BO‘YICHA FLEYKA TEKSHIRUV KALKULYATORI</Text>
          <TouchableOpacity style={styles.addCoopBtn} onPress={() => setNewCoopModal(true)}>
            <Plus size={13} color={COLORS.amber} />
            <Text style={styles.addCoopText}>Sex</Text>
          </TouchableOpacity>
        </View>

        {/* Coop Tabs */}
        <View style={styles.coopTabsRow}>
          {coops.map((c) => {
            const active = c === selectedCoop;
            const savedRec = summary?.records.find((r) => r.coopName === c);
            return (
              <TouchableOpacity
                key={c}
                style={[styles.coopTab, active && styles.coopTabActive]}
                onPress={() => setSelectedCoop(c)}
              >
                <Text style={[styles.coopTabText, active && styles.coopTabTextActive]}>{c}</Text>
                {savedRec && (
                  <View
                    style={[
                      styles.coopDot,
                      {
                        backgroundColor:
                          Math.abs(savedRec.diffFleyka) < 0.01 ? COLORS.primary : COLORS.danger,
                      },
                    ]}
                  />
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Inputs */}
        <View style={styles.calcForm}>
          <View style={styles.inputRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.inputLabel}>Kecha qolgan (fleyka)</Text>
              <TextInput
                style={styles.input}
                keyboardType="decimal-pad"
                value={yesterdayRem}
                onChangeText={setYesterdayRem}
                placeholder="0"
                placeholderTextColor={COLORS.textDim}
              />
              <Text style={styles.donaHint}>= {toDona(parseNum(yesterdayRem)).toLocaleString()} dona</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.inputLabel}>Ayollar sanagan (fleyka)</Text>
              <TextInput
                style={[styles.input, { borderColor: COLORS.amber }]}
                keyboardType="decimal-pad"
                value={womenCounted}
                onChangeText={setWomenCounted}
                placeholder="Masalan: 45"
                placeholderTextColor={COLORS.textDim}
              />
              <Text style={styles.donaHint}>= {toDona(womenVal).toLocaleString()} dona</Text>
            </View>
          </View>

          <View style={styles.inputRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.inputLabel}>Bugungi ketgan (fleyka)</Text>
              <TextInput
                style={styles.input}
                keyboardType="decimal-pad"
                value={dispatched}
                onChangeText={setDispatched}
                placeholder="0"
                placeholderTextColor={COLORS.textDim}
              />
              <Text style={styles.donaHint}>= {toDona(dispatchedVal).toLocaleString()} dona</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.inputLabel}>Bugun qolgan (fleyka)</Text>
              <TextInput
                style={styles.input}
                keyboardType="decimal-pad"
                value={remaining}
                onChangeText={setRemaining}
                placeholder="0"
                placeholderTextColor={COLORS.textDim}
              />
              <Text style={styles.donaHint}>= {toDona(remainingVal).toLocaleString()} dona</Text>
            </View>
          </View>

          <View>
            <Text style={styles.inputLabel}>Singan tuxum (fleyka)</Text>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              value={broken}
              onChangeText={setBroken}
              placeholder="0"
              placeholderTextColor={COLORS.textDim}
            />
            <Text style={styles.donaHint}>= {toDona(brokenVal).toLocaleString()} dona</Text>
          </View>

          {/* Auto Formula Display */}
          <View style={styles.formulaBox}>
            <Text style={styles.formulaLabel}>
              Hisoblangan yig‘indi = Ketgan ({dispatchedVal}) + Qolgan ({remainingVal}) + Singan ({brokenVal})
            </Text>
            <Text style={styles.formulaVal}>
              {calculatedTotal} fleyka ({toDona(calculatedTotal).toLocaleString()} dona)
            </Text>
          </View>

          {/* Instant Visual Reconciliation Badge */}
          <View
            style={[
              styles.reconBadge,
              isBalanced ? styles.reconBadgeGreen : styles.reconBadgeRed,
            ]}
          >
            {isBalanced ? (
              <CheckCircle2 size={20} color={COLORS.primary} />
            ) : (
              <AlertTriangle size={20} color={COLORS.danger} />
            )}
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.reconBadgeTitle,
                  { color: isBalanced ? COLORS.primary : COLORS.danger },
                ]}
              >
                {isBalanced
                  ? 'TO‘G‘RI CHIQDI (0 fleyka farq)'
                  : `FARQ BOR: ${diffFleyka > 0 ? '+' : ''}${diffFleyka} fleyka (${diffDona > 0 ? '+' : ''}${diffDona} dona)`}
              </Text>
              <Text style={styles.reconBadgeSub}>
                Ayollar sanagan: {womenVal} fleyka • Hisoblangan: {calculatedTotal} fleyka
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.savePrimaryBtn}
            onPress={handleSaveCoopRecord}
            disabled={savingCoop}
          >
            <Send size={16} color="#090E1A" />
            <Text style={styles.savePrimaryText}>
              {savingCoop ? 'Saqlanmoqda...' : `${selectedCoop} hisobotini saqlash va yuborish`}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 5. 2-3 DAY EGG WEIGHT TRACKER & REPORT */}
      <View style={[styles.sectionCard, CARD_SHADOW]}>
        <View style={styles.secHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Scale size={16} color={COLORS.amber} />
            <Text style={styles.sectionTitle}>TUXUM VAZNINI O‘LCHASH (2–3 KUNLIK)</Text>
          </View>
        </View>

        <View style={styles.coopTabsRow}>
          {coops.map((c) => (
            <TouchableOpacity
              key={c}
              style={[styles.miniChip, weightCoop === c && styles.miniChipActive]}
              onPress={() => setWeightCoop(c)}
            >
              <Text style={[styles.miniChipText, weightCoop === c && { color: '#090E1A' }]}>
                {c}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Oddiy (10 fleyka) vs Katta tuxumlar (alohida) */}
        <View style={styles.coopTabsRow}>
          <TouchableOpacity
            style={[styles.miniChip, eggType === 'oddiy' && styles.miniChipActive]}
            onPress={() => {
              setEggType('oddiy');
              setBatchFleykaCount('10');
            }}
          >
            <Text style={[styles.miniChipText, eggType === 'oddiy' && { color: '#090E1A' }]}>
              Oddiy (10 fleyka birga)
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.miniChip, eggType === 'katta' && styles.miniChipActive]}
            onPress={() => setEggType('katta')}
          >
            <Text style={[styles.miniChipText, eggType === 'katta' && { color: '#090E1A' }]}>
              Katta tuxumlar (alohida)
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.inputRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.inputLabel}>
              {eggType === 'katta' ? 'Katta tuxumlar (kg)' : '10 fleyka og‘irligi (kg)'}
            </Text>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              value={batchKg}
              onChangeText={setBatchKg}
              placeholder="Masalan: 18.6"
              placeholderTextColor={COLORS.textDim}
            />
          </View>
          <View style={{ width: 110 }}>
            <Text style={styles.inputLabel}>Fleyka soni</Text>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              value={batchFleykaCount}
              onChangeText={setBatchFleykaCount}
              placeholder="10"
              placeholderTextColor={COLORS.textDim}
            />
          </View>
        </View>

        {batchKgVal > 0 && (
          <View style={[styles.formulaBox, { marginTop: 8 }]}>
            <Text style={styles.formulaLabel}>
              Avtomatik hisob ({batchCountVal} fleyka = {toDona(batchCountVal).toLocaleString()} dona):
            </Text>
            <Text style={styles.formulaVal}>
              1 fleyka = {computedOneFleykaKg} kg • 1 dona = {computedOneEggGrams} g
            </Text>
          </View>
        )}

        <TextInput
          style={[styles.input, { marginTop: 8 }]}
          value={weightNotes}
          onChangeText={setWeightNotes}
          placeholder="Izoh (ixtiyoriy)"
          placeholderTextColor={COLORS.textDim}
        />

        <View style={styles.weightActionRow}>
          <TouchableOpacity style={styles.photoBtn} onPress={() => setCameraOpen(true)}>
            <Camera size={16} color={COLORS.sky} />
            <Text style={styles.photoBtnText}>
              {weightPhoto ? 'Tarozi rasmi yuklandi ✓' : 'Tarozi rasmi (Foto)'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.weightSaveBtn}
            onPress={handleSaveWeight}
            disabled={savingWeight}
          >
            <Text style={styles.weightSaveText}>
              {savingWeight ? 'Yuborilmoqda...' : 'Vaznni saqlash'}
            </Text>
          </TouchableOpacity>
        </View>

        {weightPhoto && (
          <Image
            source={{ uri: weightPhoto }}
            style={styles.previewImg}
            resizeMode="cover"
          />
        )}

        {/* Weight History */}
        {(summary?.weightHistory?.length ?? 0) > 0 && (
          <View style={styles.historyWrap}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <History size={14} color={COLORS.textMuted} />
              <Text style={styles.historyTitle}>Oxirgi vazn o‘lchovlari</Text>
            </View>
            {summary!.weightHistory.slice(0, 5).map((w) => (
              <View key={w.id} style={styles.historyRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.historyMain}>
                    {w.coopName} • {w.eggType === 'katta' ? 'Katta tuxumlar' : 'Oddiy'} (
                    {w.batchFleykaCount ?? 10} fl = {w.batchKg ?? round2(w.fleykaKg * 10)} kg)
                  </Text>
                  <Text style={styles.historySub}>
                    1 fl = {w.fleykaKg} kg • 1 dona = {w.avgEggGrams} g • {w.date} • {w.measuredByName}
                    {w.notes ? ` • ${w.notes}` : ''}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </View>

      {/* Camera Modal for Scale Photo */}
      <CameraCaptureModal
        visible={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(base64) => {
          setWeightPhoto(base64);
          setCameraOpen(false);
        }}
      />

      {/* Manager Dispatch Plan Modal */}
      <Modal visible={planModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Bugungi Tuxum Rejasi (Fleyka)</Text>
            <Text style={styles.modalSub}>1 fleyka = 30 dona tuxum</Text>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              placeholder="Nechta fleyka jo‘natiladi? (masalan: 120)"
              placeholderTextColor={COLORS.textDim}
              value={planTargetInput}
              onChangeText={setPlanTargetInput}
            />
            {parseNum(planTargetInput) > 0 && (
              <Text style={[styles.donaHint, { marginTop: 4, marginBottom: 8 }]}>
                = {toDona(parseNum(planTargetInput)).toLocaleString()} dona tuxum
              </Text>
            )}
            <TextInput
              style={[styles.input, { marginTop: 6 }]}
              placeholder="Izoh (masalan: Ertalabki reysga)"
              placeholderTextColor={COLORS.textDim}
              value={planNotesInput}
              onChangeText={setPlanNotesInput}
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setPlanModal(false)}>
                <Text style={{ color: COLORS.textMuted, fontWeight: '600' }}>Bekor</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleSavePlan} disabled={savingPlan}>
                <Text style={{ color: '#090E1A', fontWeight: '800' }}>
                  {savingPlan ? 'Saqlanmoqda...' : 'Saqlash'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Add Coop Modal */}
      <Modal visible={newCoopModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Yangi Sex Qo‘shish</Text>
            <TextInput
              style={styles.input}
              placeholder="Masalan: 4-sex"
              placeholderTextColor={COLORS.textDim}
              value={newCoopName}
              onChangeText={setNewCoopName}
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setNewCoopModal(false)}>
                <Text style={{ color: COLORS.textMuted, fontWeight: '600' }}>Bekor</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleAddCoop}>
                <Text style={{ color: '#090E1A', fontWeight: '800' }}>Qo‘shish</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  loadingWrap: { padding: 36, alignItems: 'center', gap: 10 },
  loadingText: { color: COLORS.textMuted, fontSize: 13 },
  heroCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.35)',
    padding: 16,
  },
  heroHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    gap: 8,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.amber,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  heroBadgeText: { color: '#090E1A', fontSize: 10, fontWeight: '800' },
  editPlanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(245,158,11,0.14)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  editPlanText: { color: COLORS.amber, fontSize: 12, fontWeight: '700' },
  heroMainVal: { color: COLORS.text, fontSize: 32, fontWeight: '900' },
  heroUnit: { color: COLORS.amber, fontSize: 18, fontWeight: '700' },
  heroSubVal: { color: COLORS.textMuted, fontSize: 13, marginTop: 2 },
  heroMeta: { color: COLORS.textDim, fontSize: 11, marginTop: 6 },
  heroEmpty: { color: COLORS.amber, fontSize: 15, fontWeight: '700' },

  reminderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.amber,
    borderRadius: 14,
    padding: 14,
  },
  reminderTitle: { color: '#090E1A', fontSize: 14, fontWeight: '900' },
  reminderSub: { color: '#1E293B', fontSize: 12, fontWeight: '600', marginTop: 2 },

  sectionCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
  },
  secHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { color: COLORS.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },

  balanceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  balanceBox: {
    width: '48.5%',
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
  },
  balanceLabel: { color: COLORS.textMuted, fontSize: 11, fontWeight: '600' },
  balanceVal: { color: COLORS.text, fontSize: 18, fontWeight: '800', marginTop: 4 },
  balanceDona: { color: COLORS.textDim, fontSize: 11, marginTop: 2 },

  closingBox: {
    marginTop: 10,
    backgroundColor: 'rgba(34,197,94,0.1)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(34,197,94,0.3)',
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  closingLabel: { color: COLORS.primary, fontSize: 12, fontWeight: '700' },
  closingVal: { color: COLORS.primary, fontSize: 18, fontWeight: '900' },

  addCoopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(245,158,11,0.14)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  addCoopText: { color: COLORS.amber, fontSize: 11, fontWeight: '700' },

  coopTabsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  coopTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  coopTabActive: { backgroundColor: COLORS.amber, borderColor: COLORS.amber },
  coopTabText: { color: COLORS.textMuted, fontSize: 13, fontWeight: '700' },
  coopTabTextActive: { color: '#090E1A', fontWeight: '900' },
  coopDot: { width: 8, height: 8, borderRadius: 4 },

  calcForm: { gap: 10 },
  inputRow: { flexDirection: 'row', gap: 10 },
  inputLabel: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', marginBottom: 4 },
  input: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  donaHint: { color: COLORS.textDim, fontSize: 11, marginTop: 3 },

  formulaBox: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  formulaLabel: { color: COLORS.textMuted, fontSize: 11 },
  formulaVal: { color: COLORS.text, fontSize: 16, fontWeight: '800', marginTop: 3 },

  reconBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  reconBadgeGreen: {
    backgroundColor: 'rgba(34,197,94,0.14)',
    borderColor: 'rgba(34,197,94,0.4)',
  },
  reconBadgeRed: {
    backgroundColor: 'rgba(239,68,68,0.14)',
    borderColor: 'rgba(239,68,68,0.45)',
  },
  reconBadgeTitle: { fontSize: 14, fontWeight: '900' },
  reconBadgeSub: { color: COLORS.textMuted, fontSize: 11, marginTop: 2 },

  savePrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: 12,
    marginTop: 4,
  },
  savePrimaryText: { color: '#090E1A', fontSize: 14, fontWeight: '900' },

  miniChip: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  miniChipActive: { backgroundColor: COLORS.amber, borderColor: COLORS.amber },
  miniChipText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700' },

  weightActionRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  photoBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(56,189,248,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(56,189,248,0.35)',
    paddingVertical: 11,
    borderRadius: 10,
  },
  photoBtnText: { color: COLORS.sky, fontSize: 12, fontWeight: '700' },
  weightSaveBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.amber,
    paddingVertical: 11,
    borderRadius: 10,
  },
  weightSaveText: { color: '#090E1A', fontSize: 13, fontWeight: '800' },
  previewImg: { width: '100%', height: 140, borderRadius: 10, marginTop: 10 },

  historyWrap: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  historyTitle: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700' },
  historyRow: {
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.05)',
  },
  historyMain: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  historySub: { color: COLORS.textDim, fontSize: 11, marginTop: 2 },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
  },
  modalTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800', marginBottom: 4 },
  modalSub: { color: COLORS.textMuted, fontSize: 12, marginBottom: 12 },
  modalBtns: { flexDirection: 'row', gap: 10, marginTop: 14 },
  cancelBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceAlt,
  },
  saveBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: COLORS.amber,
  },
});
