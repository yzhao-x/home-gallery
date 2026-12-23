export type LocalDate = {
  year: string
  month: string
  day: string
  key: string
  monthDay: string
  monthKey: string
}

export const localDate = (value?: string): LocalDate | null => {
  if (!value) {
    return null
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  const year = String(date.getFullYear())
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return {
    year,
    month,
    day,
    key: `${year}-${month}-${day}`,
    monthDay: `${month}-${day}`,
    monthKey: `${year}-${month}`
  }
}

export const todayLocal = () => localDate(new Date().toISOString())!
