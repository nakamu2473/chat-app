import { initializeApp, type FirebaseApp } from 'firebase/app'
import { getDatabase, type Database } from 'firebase/database'
import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL,
  type FirebaseStorage,
} from 'firebase/storage'
import { getAuth, type Auth } from 'firebase/auth'
import type { AppConfig } from '@/types'

declare global {
  interface Window {
    APP_CONFIG: AppConfig | null | undefined
  }
}

export let app: FirebaseApp | null = null
export let db: Database | null = null
export let storage: FirebaseStorage | null = null
export let auth: Auth | null = null

const config: AppConfig | null = window.APP_CONFIG ?? null

export const useFirebase = !!(
  config?.firebase?.apiKey && config.firebase.apiKey !== 'YOUR_API_KEY'
)

export function initFirebase(): void {
  if (!useFirebase || !config) return
  try {
    app = initializeApp(config.firebase)
    db = getDatabase(app)
    storage = getStorage(app)
    auth = getAuth(app)
  } catch (e) {
    console.error('Firebase init error:', e)
  }
}

/**
 * ファイルを Firebase Storage にアップロードしてダウンロードURLを返す。
 * 保存先は `${path}.${拡張子}`（拡張子はファイル名から取得）。
 */
export async function uploadFile(path: string, file: File): Promise<string> {
  if (!storage) throw new Error('Firebase Storage not configured')
  const ext = file.name.split('.').pop()
  const sRef = storageRef(storage, `${path}.${ext}`)
  await uploadBytes(sRef, file)
  return getDownloadURL(sRef)
}

export { config as appConfig }
