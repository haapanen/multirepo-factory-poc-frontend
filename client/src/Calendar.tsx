import { useId, useState } from 'react'
import type { Todo } from './api'
import { isOverdue, isoDay, today } from './dates'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// The first day of the current month in the browser's time zone.
function currentMonth(): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), 1)
}

// The days of a month in weeks from Monday to Sunday, with null for the cells outside the month.
function weeksOf(year: number, month: number): (number | null)[][] {
  const blanks = (new Date(year, month, 1).getDay() + 6) % 7
  // Day 0 of the next month is the last day of this one.
  const days = new Date(year, month + 1, 0).getDate()
  return Array.from({ length: Math.ceil((blanks + days) / 7) }, (_, week) =>
    WEEKDAYS.map((_, weekday) => {
      const day = week * 7 + weekday - blanks + 1
      return day >= 1 && day <= days ? day : null
    }),
  )
}

function Day({ date, day, todos }: { date: string; day: number; todos: Todo[] }) {
  return (
    <td aria-current={date === today() ? 'date' : undefined}>
      <span className="day">{day}</span>
      {todos.length > 0 && (
        <ul aria-label={`Due ${date}`}>
          {todos.map((todo) => (
            <li key={todo.id} className={todo.completedAt ? 'done' : undefined}>
              <span>{todo.title}</span>
              {isOverdue(todo) && <small className="overdue">Overdue</small>}
            </li>
          ))}
        </ul>
      )}
    </td>
  )
}

/** Shows todos on their due dates, one month at a time. Todos without a due date are left out. */
export default function Calendar({ todos }: { todos: Todo[] }) {
  const [shown, setShown] = useState(currentMonth)
  const headingId = useId()
  const year = shown.getFullYear()
  const month = shown.getMonth()

  return (
    <section className="calendar">
      <div className="month">
        <button type="button" aria-label="Previous month" onClick={() => setShown(new Date(year, month - 1, 1))}>
          ‹
        </button>
        <h2 id={headingId}>{shown.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2>
        <button type="button" aria-label="Next month" onClick={() => setShown(new Date(year, month + 1, 1))}>
          ›
        </button>
        <button type="button" className="current" onClick={() => setShown(currentMonth())}>
          Current month
        </button>
      </div>

      <table aria-labelledby={headingId}>
        <thead>
          <tr>
            {WEEKDAYS.map((weekday) => (
              <th key={weekday} scope="col">
                {weekday}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(year, month).map((week, row) => (
            <tr key={row}>
              {week.map((day, column) => {
                if (day === null) return <td key={column} />
                const date = isoDay(year, month, day)
                return <Day key={column} date={date} day={day} todos={todos.filter((t) => t.dueDate === date)} />
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
