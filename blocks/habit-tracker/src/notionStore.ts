import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPage } from "@notionhq/custom-blocks/pages"
import { NotionDataSource } from "@notionhq/custom-blocks/data-sources"
import type { NotionPageData } from "@notionhq/custom-blocks/pages"
import type { NotionDate } from "@notionhq/custom-blocks"
import type {
  CellKey,
  Habit,
  HabitColor,
  HabitStore,
  StoreStatus,
} from "./types"
import { cellKey, HABIT_COLORS, isHabitColor } from "./types"
import { todayYmd } from "./dates"
import { useQuerySubscription } from "@notionhq/custom-blocks/react"

const HABITS_KEY = "habits"
const LOG_KEY = "log"
const ROW_LIMIT = 999
const DATA_SOURCE_OPTIONS = { limit: ROW_LIMIT }
const habitsQuery = NotionDataSource.fromKey(HABITS_KEY).createQuery()
const logQuery = NotionDataSource.fromKey(LOG_KEY).createQuery()

/**
 * Date-only values use `YYYY-MM-DD`; datetime values use ISO 8601. Keeping the
 * first ten characters gives both forms the calendar day without timezone shifts.
 */
function parseDate(value: NotionDate | null): string | null {
  return value?.start.slice(0, 10) ?? null
}

function parseRelation(row: NotionPageData): string | null {
  const property = row.getPropertyByKey("habit")
  return property?.type === "relation" && !property.restricted
    ? (property.relation[0]?.id ?? null)
    : null
}

function segmentText(segment: unknown): string {
  const item = segment as { plainText?: unknown; text?: { content?: unknown } }
  const text = item.plainText ?? item.text?.content
  return typeof text === "string" ? text : ""
}

function richTextContent(row: NotionPageData, key: string): string {
  const property = row.getPropertyByKey(key)
  if (property?.type !== "rich_text" || property.restricted) return ""
  return property.richText
    .map(segmentText)
    .join("")
}

function parseHabit(row: NotionPageData, id: string): Habit {
  const title = row.getPropertyByKey("name")
  const name =
    title?.type === "title" && !title.restricted
      ? title.title
          .map(segmentText)
          .filter((part): part is string => typeof part === "string")
          .join("")
          .trim()
      : ""
  const icon = richTextContent(row, "icon").trim()
  const colorProperty = row.getPropertyByKey("color")
  const colorValue =
    colorProperty?.type === "select" ? colorProperty.select?.name : undefined
  // Unknown or missing color -> neutral gray, never a broken slot.
  const color = isHabitColor(colorValue) ? colorValue : "gray"
  return { id, name: name || "Untitled", icon, color }
}

type LogRow = { id: string; key: CellKey }

function parseLog(row: NotionPageData, id: string): LogRow | null {
  const dateProperty = row.getPropertyByKey("date")
  const date = parseDate(
    dateProperty?.type === "date" ? dateProperty.date : null
  )
  const habitId = parseRelation(row)
  if (!date || !habitId) return null
  return { id, key: cellKey(habitId, date) }
}

export function useNotionStore(): HabitStore {
  const habitsResult = useQuerySubscription(habitsQuery, DATA_SOURCE_OPTIONS)
  const logResult = useQuerySubscription(logQuery, DATA_SOURCE_OPTIONS)
  const [habitsMeta, setHabitsMeta] = useState<import("@notionhq/custom-blocks/data-sources").DataSourceState>({ status: "success", type: "loading" })
  const [logMeta, setLogMeta] = useState<import("@notionhq/custom-blocks/data-sources").DataSourceState>({ status: "success", type: "loading" })
  useEffect(() => NotionDataSource.fromKey(HABITS_KEY).subscribe(setHabitsMeta), [])
  useEffect(() => NotionDataSource.fromKey(LOG_KEY).subscribe(setLogMeta), [])
  const adapt = (result: typeof habitsResult, meta: typeof habitsMeta) => ({
    items: result.items, hasMore: result.hasMore,
    isLoading: result.status === "loading" || (meta.status === "success" && meta.type === "loading"),
    error: result.status === "error" ? result.error : meta.status === "error" ? meta.error : undefined,
    propertyIdsByKey: meta.status === "success" && meta.type === "available" ? Object.fromEntries(Object.entries(meta.getPropertiesByKey()).map(([key, p]) => [key, p?.id])) : {} as Record<string, string | undefined>,
  })
  const habitsDS = adapt(habitsResult, habitsMeta)
  const logDS = adapt(logResult, logMeta)

  // Optimistic overlay on top of host-delivered rows.
  // addedByKey: cellKey -> created page id ("" while the create is in flight).
  const [addedByKey, setAddedByKey] = useState<Map<CellKey, string | "">>(
    () => new Map()
  )
  const [removedKeys, setRemovedKeys] = useState<Set<CellKey>>(() => new Set())
  // Habits created from the block that the host may not have re-delivered yet.
  const [localHabits, setLocalHabits] = useState<Habit[]>([])
  const [edited, setEdited] = useState<Map<string, { name: string; icon: string }>>(() => new Map())
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const [lastError, setLastError] = useState<string | null>(null)
  const localHabitCount = useRef(0)

  // Duplicate rows for the same habit+day collapse to one completed cell;
  // all row ids are kept so toggling off deletes every duplicate.
  const serverLogs = useMemo(() => {
    const byKey = new Map<CellKey, string[]>()
    for (const row of logDS.items) {
      const log = parseLog(row.data, row.page.target.pageId)
      if (!log) continue
      const ids = byKey.get(log.key)
      if (ids) ids.push(log.id)
      else byKey.set(log.key, [log.id])
    }
    return byKey
  }, [logDS.items])

  // When the log query is truncated, remember where the loaded window starts
  // so streaks can cap gracefully instead of under-counting silently.
  const logWindowStart = useMemo(() => {
    if (!logDS.hasMore) return undefined
    let min: string | undefined
    for (const row of logDS.items) {
      const log = parseLog(row.data, row.page.target.pageId)
      if (!log) continue
      const date = log.key.slice(log.key.indexOf("|") + 1)
      if (min === undefined || date < min) min = date
    }
    return min ?? todayYmd()
  }, [logDS.hasMore, logDS.items])

  const habits = useMemo(() => {
    const fromServer = habitsDS.items.map((item) => parseHabit(item.data, item.page.target.pageId))
    const seen = new Set(fromServer.map((h) => h.id))
    const extras = localHabits.filter((h) => !seen.has(h.id))
    return [...fromServer, ...extras].filter((h) => !hidden.has(h.id)).map((h) => edited.has(h.id) ? { ...h, ...edited.get(h.id)! } : h)
  }, [habitsDS.items, localHabits, edited, hidden])

  // Retain optimistic changes until the host has delivered the updated rows.
  useEffect(() => {
    const rows = habitsDS.items.map((item) => parseHabit(item.data, item.page.target.pageId))
    setEdited((prev) => {
      const next = new Map(prev)
      for (const h of rows) {
        const edit = next.get(h.id)
        if (edit && edit.name === h.name && edit.icon === h.icon) next.delete(h.id)
      }
      return next.size === prev.size ? prev : next
    })
    setHidden((prev) => {
      const present = new Set(rows.map((h) => h.id))
      const next = new Set([...prev].filter((id) => present.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [habitsDS.items])

  const completed = useMemo(() => {
    const set = new Set<CellKey>(serverLogs.keys())
    for (const key of addedByKey.keys()) set.add(key)
    for (const key of removedKeys) set.delete(key)
    return set
  }, [serverLogs, addedByKey, removedKeys])

  const habitsById = useMemo(() => {
    const map = new Map<string, Habit>()
    for (const h of habits) map.set(h.id, h)
    return map
  }, [habits])

  const toggle = useCallback(
    async (habitId: string, date: string, next: boolean): Promise<boolean> => {
      const key = cellKey(habitId, date)
      if (next) {
        // Optimistically mark done.
        setAddedByKey((prev) => new Map(prev).set(key, ""))
        setRemovedKeys((prev) => {
          if (!prev.has(key)) return prev
          const copy = new Set(prev)
          copy.delete(key)
          return copy
        })
        const habitName = habitsById.get(habitId)?.name ?? "Habit"
        const result = await createPage({
          parent: { type: "data_source_key", dataSourceKey: LOG_KEY },
          properties: {
            name: {
              type: "title",
              title: [
                { type: "text", text: { content: `${habitName} — ${date}` } },
              ],
            },
            date: { type: "date", date: { start: date } },
            habit: { type: "relation", relation: [{ id: habitId }] },
          },
        })
        if (result.status === "success") {
          const pageId = result.page.target.pageId
          setAddedByKey((prev) => new Map(prev).set(key, pageId))
          return true
        }
        // Revert.
        setAddedByKey((prev) => {
          const copy = new Map(prev)
          copy.delete(key)
          return copy
        })
        setLastError("Couldn't save that check — it was undone.")
        return false
      }

      // Toggling off: archive every matching row (duplicates included).
      const localId = addedByKey.get(key)
      if (localId === "") {
        // The create is still in flight; ignore this tap rather than race it.
        return false
      }
      const ids = new Set<string>(serverLogs.get(key) ?? [])
      if (localId !== undefined) ids.add(localId)
      if (ids.size === 0) return false
      setRemovedKeys((prev) => new Set(prev).add(key))
      const results = await Promise.all(
        [...ids].map(async (id) => {
          return NotionDataSource.fromKey(LOG_KEY).page(id).archive()
        })
      )
      if (results.every((r) => r.status === "success")) return true
      // Revert.
      setRemovedKeys((prev) => {
        const copy = new Set(prev)
        copy.delete(key)
        return copy
      })
      setLastError("Couldn't remove that check — it was restored.")
      return false
    },
    [addedByKey, serverLogs, habitsById]
  )

  const createHabit = useCallback(
    async (name: string): Promise<boolean> => {
      // Pick the least-used color for the new habit.
      const usage = new Map<HabitColor, number>(HABIT_COLORS.map((c) => [c, 0]))
      for (const h of habits) {
        if (isHabitColor(h.color))
          usage.set(h.color, (usage.get(h.color) ?? 0) + 1)
      }
      let color: HabitColor = HABIT_COLORS[0]
      let best = Number.POSITIVE_INFINITY
      for (const c of HABIT_COLORS) {
        const n = usage.get(c) ?? 0
        if (n < best) {
          best = n
          color = c
        }
      }
      const icon = "🌱"
      // Optimistic row (non-toggleable until the real page id arrives).
      localHabitCount.current += 1
      const tempId = `pending-${localHabitCount.current}`
      setLocalHabits((prev) => [
        ...prev,
        { id: tempId, name, icon, color, pending: true },
      ])
      const result = await createPage({
        parent: { type: "data_source_key", dataSourceKey: HABITS_KEY },
        properties: {
          name: {
            type: "title",
            title: [{ type: "text", text: { content: name } }],
          },
          icon: {
            type: "rich_text",
            richText: [{ type: "text", text: { content: icon } }],
          },
          color: { type: "select", select: { name: color } },
        },
      })
      if (result.status === "success") {
        const pageId = result.page.target.pageId
        setLocalHabits((prev) =>
          prev.map((h) =>
            h.id === tempId ? { id: pageId, name, icon, color } : h
          )
        )
        return true
      }
      // Revert the optimistic row.
      setLocalHabits((prev) => prev.filter((h) => h.id !== tempId))
      setLastError("Couldn't create the habit — it was removed.")
      return false
    },
    [habits]
  )

  const updateHabit = useCallback(async (id: string, name: string, icon: string): Promise<boolean> => {
    const trimmed = name.trim()
    const trimmedIcon = icon.trim()
    if (!trimmed) return false
    setLastError(null)
    try {
      const row = habitsDS.items.find((item) => item.page.target.pageId === id)
      if (!row) throw new Error("Could not load habit")
      const updated = await row.page.updateByKey({ properties: {
        name: { type: "title", title: [{ type: "text", text: { content: trimmed } }] },
        icon: { type: "rich_text", richText: trimmedIcon ? [{ type: "text", text: { content: trimmedIcon } }] : [] },
      } })
      if (updated.status !== "success") throw new Error("Could not update habit")
      setEdited((prev) => new Map(prev).set(id, { name: trimmed, icon: trimmedIcon }))
      setLocalHabits((prev) => prev.map((h) => h.id === id ? { ...h, name: trimmed, icon: trimmedIcon } : h))
      return true
    } catch {
      setLastError("Couldn't update that habit. Please try again.")
      return false
    }
  }, [habitsDS.items])

  const removeHabit = useCallback(async (id: string): Promise<boolean> => {
    try {
      const archived = await NotionDataSource.fromKey(HABITS_KEY).page(id).archive()
      if (archived.status !== "success") throw new Error("Could not archive habit")
      setHidden((prev) => new Set(prev).add(id))
      setLocalHabits((prev) => prev.filter((h) => h.id !== id))
      return true
    } catch {
      setLastError("Couldn't remove that habit. Please try again.")
      return false
    }
  }, [])

  const clearError = useCallback(() => setLastError(null), [])

  let status: StoreStatus = "ready"
  let unboundDetail: string | undefined
  const missingBinding =
    !habitsDS.propertyIdsByKey.name ||
    !habitsDS.propertyIdsByKey.icon ||
    !habitsDS.propertyIdsByKey.color ||
    !logDS.propertyIdsByKey.name ||
    !logDS.propertyIdsByKey.date ||
    !logDS.propertyIdsByKey.habit
  const restrictedRows = habitsDS.items.some(({data}) => ["name", "icon", "color"].some(key => data.getPropertyByKey(key)?.restricted)) || logDS.items.some(({data}) => ["date", "habit"].some(key => data.getPropertyByKey(key)?.restricted))
  const dataSourceError = habitsDS.error ?? logDS.error
  if (
    (habitsDS.isLoading && habitsDS.items.length === 0) ||
    (logDS.isLoading && logDS.items.length === 0)
  ) {
    status = "loading"
  } else if (dataSourceError || missingBinding || restrictedRows) {
    status = "unbound"
    unboundDetail =
      dataSourceError?.message ?? (restrictedRows ? "Some required values are restricted; changes are disabled." : undefined) ??
      "Map the habit and log data sources and their required properties in the block settings."
  }

  return useMemo(
    () => ({
      status,
      unboundDetail,
      habits,
      completed,
      logWindowStart,
      toggle,
      createHabit,
      updateHabit,
      removeHabit,
      lastError,
      clearError,
    }),
    [
      status,
      unboundDetail,
      habits,
      completed,
      logWindowStart,
      toggle,
      createHabit,
      updateHabit,
      removeHabit,
      lastError,
      clearError,
    ]
  )
}
