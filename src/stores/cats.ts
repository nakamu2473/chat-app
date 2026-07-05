import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ref as dbRef, onValue, set, remove, update } from 'firebase/database'
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage'
import { db, storage, useFirebase } from '@/firebase'
import { uid, todayStr, fmtTime } from '@/utils/helpers'
import { useAppStore } from './app'
import { useCalendarStore } from './calendar'
import type {
  CatData,
  CatProfile,
  WeightRecord,
  FoodType,
  MedicineItem,
  MedLog,
  VisitRecord,
  SymptomRecord,
  QuickLog,
  TodayNote,
  WaterLog,
} from '@/types'

export const CAT_IDS = ['nekoshi', 'mei', 'karu'] as const
export type CatId = (typeof CAT_IDS)[number]

export const CAT_DEFAULTS: Record<CatId, { name: string; emoji: string; color: string }> = {
  nekoshi: { name: 'ネコ氏', emoji: '🐱', color: '#3d6b5e' },
  mei: { name: 'メイ', emoji: '🌸', color: '#e91e8c' },
  karu: { name: 'カル', emoji: '🍊', color: '#c4773b' },
}

export const useCatsStore = defineStore('cats', () => {
  const cats = ref<Record<string, CatData>>({})
  const waterLog = ref<Record<string, WaterLog>>({})

  function getCat(catId: string): CatData {
    return cats.value[catId] || {}
  }
  function getCatProfile(catId: string): CatProfile {
    return getCat(catId).profile || {}
  }
  function catName(catId: string): string {
    return getCatProfile(catId).name || CAT_DEFAULTS[catId as CatId]?.name || catId
  }

  function startListener() {
    if (!useFirebase || !db) return
    CAT_IDS.forEach((catId) => {
      onValue(dbRef(db!, `cats/${catId}`), (snap) => {
        cats.value[catId] = snap.val() || {}
      })
    })
    onValue(dbRef(db!, 'water_log'), (snap) => {
      const val = snap.val()
      waterLog.value = val || {}
    })
  }

  // ---- 記録の共通永続化 ----
  type CatRecordKey = Exclude<keyof CatData, 'profile'>

  async function setCatRecord(catId: string, key: CatRecordKey, rec: { id: string }): Promise<void> {
    if (useFirebase && db) {
      await set(dbRef(db, `cats/${catId}/${key}/${rec.id}`), rec)
    } else {
      ensureCat(catId)
      const cat = cats.value[catId] as unknown as Record<CatRecordKey, Record<string, unknown> | undefined>
      if (!cat[key]) cat[key] = {}
      cat[key]![rec.id] = rec
      cats.value = { ...cats.value }
    }
  }

  async function delCatRecord(catId: string, key: CatRecordKey, id: string): Promise<void> {
    if (useFirebase && db) {
      await remove(dbRef(db, `cats/${catId}/${key}/${id}`))
    } else {
      const cat = cats.value[catId] as unknown as Record<CatRecordKey, Record<string, unknown> | undefined> | undefined
      delete cat?.[key]?.[id]
      cats.value = { ...cats.value }
    }
  }

  // ---- 水 ----
  async function logWater(location: '1F' | '2F'): Promise<void> {
    const appStore = useAppStore()
    const log: WaterLog = { id: uid(), type: 'water', location, ts: Date.now(), who: appStore.currentUser }
    if (useFirebase && db) {
      await set(dbRef(db, `water_log/${log.id}`), log)
    } else {
      waterLog.value = { ...waterLog.value, [log.id]: log }
    }
  }

  async function delWaterLog(id: string): Promise<void> {
    if (useFirebase && db) {
      await remove(dbRef(db, `water_log/${id}`))
    } else {
      const next = { ...waterLog.value }
      delete next[id]
      waterLog.value = next
    }
  }

  // ---- クイックログ ----
  async function quickLog(catId: string, type: 'food' | 'med'): Promise<void> {
    const appStore = useAppStore()
    const log: QuickLog = { id: uid(), type, ts: Date.now(), who: appStore.currentUser }
    await setCatRecord(catId, 'quick_log', log)
  }

  // ---- 今日の様子 ----
  async function addTodayNote(catId: string, text: string): Promise<void> {
    const appStore = useAppStore()
    const note: TodayNote = {
      id: uid(),
      date: todayStr(),
      time: fmtTime(new Date()),
      text,
      ts: Date.now(),
      who: appStore.currentUser,
    }
    await setCatRecord(catId, 'today_notes', note)
  }

  // ---- 体重 ----
  async function addWeight(catId: string, value: number, date: string): Promise<void> {
    const appStore = useAppStore()
    const rec: WeightRecord = { id: uid(), value, date, ts: new Date(date).getTime() || Date.now(), who: appStore.currentUser }
    await setCatRecord(catId, 'weight', rec)
  }

  async function delWeight(catId: string, id: string): Promise<void> {
    await delCatRecord(catId, 'weight', id)
  }

  // ---- プロフィール ----
  async function saveProfile(catId: string, prof: CatProfile): Promise<void> {
    if (useFirebase && db) {
      await set(dbRef(db, `cats/${catId}/profile`), prof)
    } else {
      ensureCat(catId)
      cats.value[catId].profile = prof
      cats.value = { ...cats.value }
    }
  }

  async function uploadCatIcon(catId: string, file: File): Promise<void> {
    if (useFirebase && db) {
      if (!storage) throw new Error('Storage not configured')
      const ext = file.name.split('.').pop()
      const sRef = storageRef(storage, `cats/${catId}/icon.${ext}`)
      await uploadBytes(sRef, file)
      const url = await getDownloadURL(sRef)
      await update(dbRef(db, `cats/${catId}/profile`), { icon_url: url })
    } else {
      // デモモード: ローカルURLでメモリ上に保持
      ensureCat(catId)
      cats.value[catId].profile = { ...getCatProfile(catId), icon_url: URL.createObjectURL(file) }
      cats.value = { ...cats.value }
    }
  }

  // ---- ごはん ----
  async function addFood(catId: string, food: Omit<FoodType, 'id'>): Promise<void> {
    const item: FoodType = { id: uid(), ...food }
    await setCatRecord(catId, 'food_types', item)
  }

  async function delFood(catId: string, id: string): Promise<void> {
    await delCatRecord(catId, 'food_types', id)
  }

  // ---- 投薬 ----
  async function addMedicine(catId: string, med: Omit<MedicineItem, 'id'>): Promise<void> {
    const item: MedicineItem = { id: uid(), ...med }
    await setCatRecord(catId, 'medicine', item)
    // 次回投薬日はカレンダーにも登録（calendar ストア経由なのでデモモードでも動く）
    if (item.next_date) {
      await useCalendarStore().addEvent(`💊 ${catName(catId)} ${item.name}`, item.next_date)
    }
  }

  async function logMed(catId: string, medId: string, medName: string): Promise<void> {
    const appStore = useAppStore()
    const log: MedLog = { id: uid(), med_id: medId, med_name: medName, date: todayStr(), ts: Date.now(), who: appStore.currentUser }
    await setCatRecord(catId, 'med_log', log)
  }

  async function delMedicine(catId: string, id: string): Promise<void> {
    await delCatRecord(catId, 'medicine', id)
  }

  // ---- 受診 ----
  async function addVisit(catId: string, visit: Omit<VisitRecord, 'id' | 'ts' | 'who'>, files: File[]): Promise<void> {
    const appStore = useAppStore()
    const photos: string[] = []
    if (files.length && storage) {
      const uploaded = await Promise.all(
        files.map(async (file) => {
          try {
            const ext = file.name.split('.').pop()
            const sRef = storageRef(storage!, `visits/${catId}/${uid()}.${ext}`)
            await uploadBytes(sRef, file)
            return await getDownloadURL(sRef)
          } catch (e) {
            console.error('visit photo upload error:', e)
            return null
          }
        }),
      )
      photos.push(...uploaded.filter((u): u is string => u !== null))
    }
    const rec: VisitRecord = { id: uid(), ...visit, photos, ts: Date.now(), who: appStore.currentUser }
    await setCatRecord(catId, 'visits', rec)
  }

  async function delVisit(catId: string, id: string): Promise<void> {
    await delCatRecord(catId, 'visits', id)
  }

  // ---- 症状 ----
  async function addSymptom(catId: string, sym: Omit<SymptomRecord, 'id' | 'ts' | 'who'>): Promise<void> {
    const appStore = useAppStore()
    const rec: SymptomRecord = { id: uid(), ...sym, ts: Date.now(), who: appStore.currentUser }
    await setCatRecord(catId, 'symptoms', rec)
  }

  async function delSymptom(catId: string, id: string): Promise<void> {
    await delCatRecord(catId, 'symptoms', id)
  }

  function ensureCat(catId: string) {
    if (!cats.value[catId]) cats.value[catId] = {}
  }

  return {
    cats,
    waterLog,
    getCat,
    getCatProfile,
    catName,
    startListener,
    logWater,
    delWaterLog,
    quickLog,
    addTodayNote,
    addWeight,
    delWeight,
    saveProfile,
    uploadCatIcon,
    addFood,
    delFood,
    addMedicine,
    logMed,
    delMedicine,
    addVisit,
    delVisit,
    addSymptom,
    delSymptom,
  }
})
