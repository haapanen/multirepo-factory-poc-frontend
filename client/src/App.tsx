import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, type Person, type Todo } from './api'
import Calendar from './Calendar'
import { isOverdue } from './dates'

const POLL_MS = 3000

interface Data {
  active: Todo[]
  archived: Todo[]
  people: Person[]
  gatewaySource: string
  apiSource: string
}

async function load(): Promise<Data> {
  const [active, archived, people, gateway, backend] = await Promise.all([
    api.list(false),
    api.list(true),
    api.people(),
    api.gatewayInfo(),
    api.apiInfo(),
  ])
  return { active, archived, people, gatewaySource: gateway.source, apiSource: backend.source }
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

// Undefined when unassigned, and also when the person is not loaded: the next poll corrects that.
function assigneeOf(todo: Todo, people: Person[]): Person | undefined {
  return people.find((p) => p.id === todo.assigneeId)
}

function AssigneeSelect(props: { todo: Todo; people: Person[]; onPick: (personId: number | null) => void }) {
  const { todo, people, onPick } = props
  return (
    <select
      aria-label={`Assign ${todo.text}`}
      value={assigneeOf(todo, people)?.id ?? ''}
      onChange={(e) => onPick(e.target.value === '' ? null : Number(e.target.value))}
    >
      <option value="">Unassigned</option>
      {people.map((person) => (
        <option key={person.id} value={person.id}>
          {person.name}
        </option>
      ))}
    </select>
  )
}

function Assignee({ todo, people }: { todo: Todo; people: Person[] }) {
  const person = assigneeOf(todo, people)
  return person && <small className="assignee">{`Assigned to ${person.name}`}</small>
}

export default function App() {
  const [data, setData] = useState<Data>()
  const [error, setError] = useState<string>()
  const [text, setText] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [personName, setPersonName] = useState('')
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
    if (text.trim() && (await sync(() => api.create(text, dueDate)))) {
      setText('')
      setDueDate('')
    }
  }

  function clearAll() {
    if (window.confirm('Delete all todos, including pinned and archived ones? This cannot be undone.')) {
      void sync(api.removeAll)
    }
  }

  async function addPerson(event: FormEvent) {
    event.preventDefault()
    if (personName.trim() && (await sync(() => api.createPerson(personName)))) setPersonName('')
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
          value={text}
          onChange={(e) => setText(e.target.value)}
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
        <button type="submit" disabled={!text.trim()}>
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
                  <span>{todo.text}</span>
                </label>
                {todo.pinned && <small className="pinned">Pinned</small>}
                <DueDate todo={todo} />
                <AssigneeSelect
                  todo={todo}
                  people={data.people}
                  onPick={(personId) =>
                    void sync(() => (personId === null ? api.unassign(todo) : api.assign(todo, personId)))
                  }
                />
                <button
                  type="button"
                  aria-label={`${todo.pinned ? 'Unpin' : 'Pin'} ${todo.text}`}
                  onClick={() => void sync(() => (todo.pinned ? api.unpin(todo) : api.pin(todo)))}
                >
                  {todo.pinned ? 'Unpin' : 'Pin'}
                </button>
                <button
                  type="button"
                  className="remove"
                  aria-label={`Delete ${todo.text}`}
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
                    <span>{todo.text}</span>
                    <DueDate todo={todo} />
                    <Assignee todo={todo} people={data.people} />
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

      {data && data.active.length + data.archived.length > 0 && (
        <button type="button" className="remove clear" onClick={clearAll}>
          Clear all todos
        </button>
      )}

      <section aria-labelledby="people">
        <h2 id="people">People</h2>
        <form onSubmit={addPerson}>
          <input
            value={personName}
            onChange={(e) => setPersonName(e.target.value)}
            placeholder="Add a person"
            aria-label="New person"
            maxLength={100}
          />
          <button type="submit" disabled={!personName.trim()}>
            Add person
          </button>
        </form>
        <ul>
          {data?.people.map((person) => (
            <li key={person.id}>
              <span>{person.name}</span>
            </li>
          ))}
        </ul>
      </section>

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
