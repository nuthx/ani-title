import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Keyboard,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react"

const ICONS = {
  undo: Undo2,
  keyboard: Keyboard,
  search: Search,
  left: ChevronLeft,
  right: ChevronRight,
  close: X,
  check: Check,
  alert: TriangleAlert,
  plus: Plus,
  down: ChevronDown,
  edit: Pencil,
  refresh: RefreshCw,
}

export function Icon({ name, size = 16, className = "" }) {
  const LucideIcon = ICONS[name]
  return <LucideIcon size={size} strokeWidth={1.8} aria-hidden="true" className={`shrink-0 ${className}`} />
}
