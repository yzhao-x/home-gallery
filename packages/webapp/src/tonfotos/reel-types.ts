import type { ReactNode } from 'react'
import type { Entry } from '../store/entry'
import type { FaceBox } from './face-style'
import type { MenuItem } from './Menu'

export type { FaceBox }

export type ReelItem = {
  key: string
  entry: Entry
  face?: FaceBox
  question?: boolean
  onConfirm?: () => void
  onReject?: () => void
  onDelete?: () => void
  onActivate?: () => void
  onOpen?: () => void
  src?: string
  label?: string
  menu?: MenuItem[]
  badge?: string
  badgeTitle?: string
  file?: { index: string, filename: string, size?: number }
}

export type ReelGroup = {
  id: string
  title: ReactNode
  subtitle?: string
  onSubtitleClick?: () => void
  onHeaderClick?: () => void
  collapsed?: boolean
  lead?: ReactNode
  count?: number
  countLabel?: string
  extra?: ReactNode
  items: ReelItem[]
}

export type ReelHandle = {
  scrollToGroup: (id: string, smooth?: boolean) => void
}
