import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, type Todo } from './api'
import Calendar from './Calendar'
import { isOverdue } from './dates'

const POLL_MS = 3000

interface Data {
  active: Todo[]
  archived: Todo[]
  gatewaySource: string
  apiSource: string
}

async function load(): Promise<Data> {
  const [active, archived, gateway, backend] = await Promise.all([
    api.list(false),
    api.list(true),
    api.gatewayInfo(),
    api.apiInfo(),
  ])
  return { active, archived, gatewaySource: gateway.source, apiSource: backend.source }
}

function DueDate({ todo }: { todo: Todo }) {
  if (!todo.dueDate) return null
  const overdue = isOverdue(todo)
  return (
    <time className={overdue ? 'due overdue' : 'due'} dateTime={todo.dueDate}>
      {`${overdue ? 'Overdue' : 'Due'} ${todo.dueDate}`}
    </time>
  )
}

export default function App() {
  const [data, setData] = useState<Data>()
  const [error, setError] = useState<string>()
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [view, setView] = useState<'list' | 'calendar'>('list')

  // Runs an optional change, then reloads, so the list always shows what the API holds.
  const sync = useCallback(async (change?: () => Promise<unknown>) => {
    try {
      await change?.()
      setData(await load())
      setError(undefined)
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    }
  }, [])

  // Polling picks up todos archived by the background service.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- state is only set after the fetch resolves
    void sync()
    const timer = setInterval(() => void sync(), POLL_MS)
    return () => clearInterval(timer)
  }, [sync])

  async function add(event: FormEvent) {
    event.preventDefault()
    if (title.trim() && (await sync(() => api.create(title, dueDate)))) {
      setTitle('')
      setDueDate('')
    }
  }

  const remaining = data?.active.filter((t) => !t.completedAt).length ?? 0

  return (
    <main>
      <header>
        <h1>Todos</h1>
        {data && <p>{remaining === 0 ? 'Nothing left to do' : `${remaining} left to do`}</p>}
      </header>

      <form onSubmit={add}>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a todo"
          aria-label="New todo"
          maxLength={200}
          autoFocus
        />
        <input
          type="date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          aria-label="Due date"
          title="Due date"
          max="9999-12-31"
        />
        <button type="submit" disabled={!title.trim()}>
          Add
        </button>
      </form>

      {error && (
        <p className="error" role="alert">
          Can’t reach the API, retrying. <small>{error}</small>
        </p>
      )}

      <div className="views">
        <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>
          List
        </button>
        <button type="button" aria-pressed={view === 'calendar'} onClick={() => setView('calendar')}>
          Calendar
        </button>
      </div>

      {view === 'calendar' ? (
        <Calendar todos={data?.active ?? []} />
      ) : (
        <>
          <ul>
            {data?.active.map((todo) => (
              <li key={todo.id} className={todo.completedAt ? 'done' : undefined}>
                <label>
                  <input
                    type="checkbox"
                    checked={todo.completedAt !== null}
                    onChange={(e) => {
                      const completed = e.target.checked
                      void sync(() => api.setCompleted(todo, completed))
                    }}
                  />
                  <span>{todo.title}</span>
                </label>
                {todo.pinned && <small className="pinned">Pinned</small>}
                <DueDate todo={todo} />
                <button
                  type="button"
                  aria-label={`${todo.pinned ? 'Unpin' : 'Pin'} ${todo.title}`}
                  onClick={() => void sync(() => (todo.pinned ? api.unpin(todo) : api.pin(todo)))}
                >
                  {todo.pinned ? 'Unpin' : 'Pin'}
                </button>
                <button
                  type="button"
                  className="remove"
                  aria-label={`Delete ${todo.title}`}
                  onClick={() => void sync(() => api.remove(todo))}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>

          {data && data.archived.length > 0 && (
            <details>
              <summary>Archived ({data.archived.length})</summary>
              <ul>
                {data.archived.map((todo) => (
                  <li key={todo.id} className="done">
                    <span>{todo.title}</span>
                    <DueDate todo={todo} />
                    <button type="button" onClick={() => void sync(() => api.setCompleted(todo, false))}>
                      Reopen
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {data && (
        <footer>
          <dl>
            <dt>frontend</dt>
            <dd>{data.gatewaySource}</dd>
            <dt>api</dt>
            <dd>{data.apiSource}</dd>
          </dl>
        </footer>
      )}
    </main>
  )
}
