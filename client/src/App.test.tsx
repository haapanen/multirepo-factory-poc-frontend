import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi, type Mock } from 'vitest'
import type { Person, Todo } from './api'
import App from './App'

let todos: Todo[]
let people: Person[]
let calls: string[]
let down: boolean
let confirm: Mock<(message?: string) => boolean>

const todo = (id: number, text: string, rest: Partial<Todo> = {}): Todo => ({
  id,
  text,
  createdAt: '2026-01-01T00:00:00Z',
  completedAt: null,
  archivedAt: null,
  dueDate: null,
  pinned: false,
  assigneeId: null,
  ...rest,
})

// A small in-memory API behind fetch, so the tests cover the requests the app really sends.
function fakeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (down) return Promise.resolve(new Response(null, { status: 502 }))
  const method = init.method ?? 'GET'
  const body = init.body ? JSON.parse(init.body as string) : undefined
  const { pathname, searchParams } = new URL(url, 'http://localhost')
  if (method !== 'GET') calls.push(`${method} ${pathname} ${init.body ?? ''}`.trim())

  if (pathname === '/info') return Promise.resolve(Response.json({ source: 'test gateway' }))
  if (pathname === '/api/info') return Promise.resolve(Response.json({ source: 'test api' }))
  if (pathname === '/api/people') {
    if (method === 'GET') return Promise.resolve(Response.json(people))
    const person: Person = { id: people.length + 11, name: body.name.trim() }
    people.push(person)
    return Promise.resolve(Response.json(person, { status: 201 }))
  }
  if (method === 'GET') {
    const archived = searchParams.get('archived') === 'true'
    return Promise.resolve(Response.json(todos.filter((t) => (t.archivedAt !== null) === archived)))
  }
  const pin = /^\/api\/todos\/(\d+)\/(pin|unpin)$/.exec(pathname)
  if (method === 'POST' && pin) {
    const target = todos.find((t) => t.id === Number(pin[1]))
    if (!target) return Promise.resolve(new Response(null, { status: 404 }))
    target.pinned = pin[2] === 'pin'
    if (target.pinned) target.archivedAt = null
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  const assign = /^\/api\/todos\/(\d+)\/(assign|unassign)$/.exec(pathname)
  if (method === 'POST' && assign) {
    const target = todos.find((t) => t.id === Number(assign[1]))
    if (!target) return Promise.resolve(new Response(null, { status: 404 }))
    if (assign[2] === 'assign' && !people.some((p) => p.id === body.personId))
      return Promise.resolve(new Response(null, { status: 400 }))
    target.assigneeId = assign[2] === 'assign' ? body.personId : null
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  if (method === 'POST') {
    const created = todo(todos.length + 1, body.text, { dueDate: body.dueDate ?? null })
    todos.push(created)
    return Promise.resolve(Response.json(created, { status: 201 }))
  }
  if (method === 'DELETE' && pathname === '/api/todos') {
    todos = []
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  const id = Number(pathname.split('/').at(-1))
  if (method === 'DELETE') {
    todos = todos.filter((t) => t.id !== id)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  const updated = todos.find((t) => t.id === id)!
  updated.completedAt = body.completed ? '2026-01-02T00:00:00Z' : null
  if (!body.completed) updated.archivedAt = null
  return Promise.resolve(Response.json(updated))
}

beforeEach(() => {
  todos = []
  people = []
  calls = []
  down = false
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
  confirm = vi.fn(() => true)
  vi.stubGlobal('confirm', confirm)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

test('adds a todo and clears the input', async () => {
  render(<App />)
  const input = screen.getByLabelText<HTMLInputElement>('New todo')
  await userEvent.type(input, 'Buy milk{Enter}')

  expect(await screen.findByRole('checkbox', { name: 'Buy milk' })).toBeTruthy()
  expect(input.value).toBe('')
  expect(calls).toEqual(['POST /api/todos {"text":"Buy milk"}'])
})

test('adds a todo with a due date and clears both inputs', async () => {
  render(<App />)
  const title = screen.getByLabelText<HTMLInputElement>('New todo')
  const dueDate = screen.getByLabelText<HTMLInputElement>('Due date')
  fireEvent.change(dueDate, { target: { value: '9999-12-31' } })
  await userEvent.type(title, 'Buy milk{Enter}')

  expect(await screen.findByText('Due 9999-12-31')).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: 'Buy milk' })).toBeTruthy()
  expect(title.value).toBe('')
  expect(dueDate.value).toBe('')
  expect(calls).toEqual(['POST /api/todos {"text":"Buy milk","dueDate":"9999-12-31"}'])
})

test('shows no date for a todo added without one', async () => {
  render(<App />)
  await userEvent.type(screen.getByLabelText('New todo'), 'Buy milk')
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))

  await screen.findByRole('checkbox', { name: 'Buy milk' })
  expect(screen.queryByText(/due/i)).toBeNull()
  expect(calls).toEqual(['POST /api/todos {"text":"Buy milk"}'])
})

// At both times it is 10 March locally but another day in UTC.
test.each([
  ['Europe/Helsinki', '2026-03-09T22:30:00Z'],
  ['America/New_York', '2026-03-11T03:30:00Z'],
])('marks only open todos due before the local today as overdue in %s', async (timeZone, now) => {
  vi.stubEnv('TZ', timeZone)
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
  expect(new Date().getDate()).toBe(10)
  const done = '2026-03-09T12:00:00Z'
  todos = [
    todo(1, 'Open yesterday', { dueDate: '2026-03-09' }),
    todo(2, 'Open today', { dueDate: '2026-03-10' }),
    todo(3, 'Done yesterday', { dueDate: '2026-03-09', completedAt: done }),
    todo(4, 'Archived yesterday', { dueDate: '2026-03-09', completedAt: done, archivedAt: done }),
  ]
  render(<App />)
  await screen.findByText('Open yesterday')

  const shown = (title: string) => screen.getByText(title).closest('li')!.querySelector('time')?.textContent
  expect(shown('Open yesterday')).toBe('Overdue 2026-03-09')
  expect(shown('Open today')).toBe('Due 2026-03-10')
  expect(shown('Done yesterday')).toBe('Due 2026-03-09')
  expect(shown('Archived yesterday')).toBe('Due 2026-03-09')
})

test('completes a todo and updates the count', async () => {
  todos = [todo(1, 'Buy milk')]
  render(<App />)
  expect(await screen.findByText('1 left to do')).toBeTruthy()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Buy milk' }))

  expect(await screen.findByText('Nothing left to do')).toBeTruthy()
  expect(calls).toEqual(['PUT /api/todos/1 {"text":"Buy milk","completed":true}'])
})

test('deletes a todo', async () => {
  todos = [todo(1, 'Buy milk')]
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete Buy milk' }))

  await waitFor(() => expect(screen.queryByText('Buy milk')).toBeNull())
  expect(calls).toEqual(['DELETE /api/todos/1'])
})

test('pins a todo', async () => {
  todos = [todo(1, 'Buy milk')]
  render(<App />)
  const pin = await screen.findByRole('button', { name: 'Pin Buy milk' })
  expect(pin.textContent).toBe('Pin')
  expect(screen.queryByText('Pinned')).toBeNull()
  await userEvent.click(pin)

  expect(await screen.findByText('Pinned')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Unpin Buy milk' }).textContent).toBe('Unpin')
  expect(screen.queryByRole('button', { name: 'Pin Buy milk' })).toBeNull()
  expect(screen.getByRole('checkbox', { name: 'Buy milk' })).toBeTruthy()
  expect(calls).toEqual(['POST /api/todos/1/pin'])
})

test('unpins a completed todo', async () => {
  todos = [todo(1, 'Buy milk', { pinned: true, completedAt: '2026-01-02T00:00:00Z' })]
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Unpin Buy milk' }))

  expect(await screen.findByRole('button', { name: 'Pin Buy milk' })).toBeTruthy()
  expect(screen.queryByText('Pinned')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Unpin Buy milk' })).toBeNull()
  expect(calls).toEqual(['POST /api/todos/1/unpin'])
})

test('marks only the pinned todo and keeps the order', async () => {
  todos = [todo(1, 'Buy milk'), todo(2, 'Call mum', { pinned: true })]
  render(<App />)
  const mark = await screen.findByText('Pinned')

  expect(mark.closest('li')).toBe(screen.getByText('Call mum').closest('li'))
  expect(screen.getByRole('button', { name: 'Pin Buy milk' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Unpin Call mum' })).toBeTruthy()
  const titles = screen.getAllByRole('checkbox').map((c) => c.closest('label')!.textContent)
  expect(titles).toEqual(['Buy milk', 'Call mum'])
})

test('shows no pin button for an archived todo', async () => {
  const done = '2026-01-02T00:00:00Z'
  todos = [todo(1, 'Buy milk', { completedAt: done, archivedAt: done })]
  render(<App />)
  await userEvent.click(await screen.findByText('Archived (1)'))

  expect(screen.getByText('Reopen')).toBeTruthy()
  expect(screen.queryByText(/pin/i)).toBeNull()
})

test('reopens an archived todo', async () => {
  const done = '2026-01-02T00:00:00Z'
  todos = [todo(1, 'Buy milk', { completedAt: done, archivedAt: done })]
  render(<App />)
  await userEvent.click(await screen.findByText('Archived (1)'))
  await userEvent.click(screen.getByText('Reopen'))

  expect(await screen.findByRole('checkbox', { name: 'Buy milk' })).toBeTruthy()
  expect(screen.queryByText(/^Archived/)).toBeNull()
  expect(calls).toEqual(['PUT /api/todos/1 {"text":"Buy milk","completed":false}'])
})

const shownAssignee = (title: string) =>
  screen.getByRole<HTMLSelectElement>('combobox', { name: `Assign ${title}` }).selectedOptions[0].textContent

test('adds a person, offers them as an assignee and clears the input', async () => {
  todos = [todo(1, 'Buy milk')]
  people = [{ id: 11, name: 'Ada' }]
  render(<App />)
  const select = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Assign Buy milk' })
  const input = screen.getByLabelText<HTMLInputElement>('New person')
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Add person' })
  expect(input.maxLength).toBe(100)
  expect(button.disabled).toBe(true)
  await userEvent.type(input, '  ')
  expect(button.disabled).toBe(true)
  await userEvent.clear(input)
  await userEvent.type(input, 'Grace')
  await userEvent.click(button)

  const section = within(screen.getByRole('region', { name: 'People' }))
  expect(await section.findByText('Grace')).toBeTruthy()
  expect(section.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Ada', 'Grace'])
  expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
    ['', 'Unassigned'],
    ['11', 'Ada'],
    ['12', 'Grace'],
  ])
  await waitFor(() => expect(input.value).toBe(''))
  expect(calls).toEqual(['POST /api/people {"name":"Grace"}'])
})

test('keeps the typed name when adding a person fails', async () => {
  render(<App />)
  await screen.findByText('Nothing left to do')
  down = true
  const input = screen.getByLabelText<HTMLInputElement>('New person')
  await userEvent.type(input, 'Ada{Enter}')

  await screen.findByRole('alert')
  expect(input.value).toBe('Ada')
})

test('assigns, reassigns and unassigns a todo', async () => {
  todos = [todo(1, 'Buy milk'), todo(2, 'Call mum', { assigneeId: 12 })]
  people = [
    { id: 11, name: 'Ada' },
    { id: 12, name: 'Grace' },
  ]
  render(<App />)
  const select = await screen.findByRole('combobox', { name: 'Assign Buy milk' })
  expect(shownAssignee('Buy milk')).toBe('Unassigned')

  for (const name of ['Ada', 'Grace', 'Unassigned']) {
    await userEvent.selectOptions(select, name)
    await waitFor(() => expect(shownAssignee('Buy milk')).toBe(name))
  }
  expect(shownAssignee('Call mum')).toBe('Grace')
  expect(screen.getByRole('checkbox', { name: 'Buy milk' })).toBeTruthy()
  expect(calls).toEqual([
    'POST /api/todos/1/assign {"personId":11}',
    'POST /api/todos/1/assign {"personId":12}',
    'POST /api/todos/1/unassign',
  ])
})

test('shows the assignee of an archived todo as text', async () => {
  const done = { completedAt: '2026-01-02T00:00:00Z', archivedAt: '2026-01-02T00:00:00Z' }
  todos = [todo(1, 'Buy milk', { ...done, assigneeId: 11 }), todo(2, 'Call mum', done)]
  people = [{ id: 11, name: 'Ada' }]
  render(<App />)
  await userEvent.click(await screen.findByText('Archived (2)'))

  const row = (title: string) => within(screen.getByText(title).closest('li')!)
  expect(row('Buy milk').getByText('Assigned to Ada')).toBeTruthy()
  expect(row('Call mum').queryByText(/assigned/i)).toBeNull()
  expect(screen.queryByRole('combobox')).toBeNull()
})

test('shows a todo as unassigned when its assignee is not loaded', async () => {
  const done = '2026-01-02T00:00:00Z'
  todos = [
    todo(1, 'Buy milk', { assigneeId: 99 }),
    todo(2, 'Call mum', { assigneeId: 99, completedAt: done, archivedAt: done }),
  ]
  render(<App />)
  await screen.findByRole('combobox', { name: 'Assign Buy milk' })

  expect(shownAssignee('Buy milk')).toBe('Unassigned')
  expect(screen.queryByText(/assigned to/i)).toBeNull()
})

test('keeps the picked due date when adding fails', async () => {
  render(<App />)
  await screen.findByText('Nothing left to do')
  down = true
  const title = screen.getByLabelText<HTMLInputElement>('New todo')
  const dueDate = screen.getByLabelText<HTMLInputElement>('Due date')
  fireEvent.change(dueDate, { target: { value: '2026-03-10' } })
  await userEvent.type(title, 'Buy milk{Enter}')

  await screen.findByRole('alert')
  expect(title.value).toBe('Buy milk')
  expect(dueDate.value).toBe('2026-03-10')
})

test('says so when the API cannot be reached, and keeps what was typed', async () => {
  render(<App />)
  await screen.findByText('Nothing left to do')
  down = true
  const input = screen.getByLabelText<HTMLInputElement>('New todo')
  await userEvent.type(input, 'Buy milk{Enter}')

  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the API')
  expect(input.value).toBe('Buy milk')
})

const activePinnedAndArchived = () => {
  const done = '2026-01-02T00:00:00Z'
  return [
    todo(1, 'Buy milk'),
    todo(2, 'Call mum', { pinned: true }),
    todo(3, 'Pay rent', { completedAt: done, archivedAt: done }),
  ]
}

test('clears all todos after confirming, and keeps what was typed', async () => {
  todos = activePinnedAndArchived()
  render(<App />)
  const title = screen.getByLabelText<HTMLInputElement>('New todo')
  const dueDate = screen.getByLabelText<HTMLInputElement>('Due date')
  fireEvent.change(dueDate, { target: { value: '2026-03-10' } })
  await userEvent.type(title, 'Water plants')
  await userEvent.click(await screen.findByRole('button', { name: 'Clear all todos' }))

  await waitFor(() => expect(screen.queryByRole('button', { name: 'Clear all todos' })).toBeNull())
  expect(screen.queryAllByRole('listitem')).toEqual([])
  expect(screen.queryByText(/^Archived/)).toBeNull()
  expect(confirm.mock.calls).toEqual([
    ['Delete all todos, including pinned and archived ones? This cannot be undone.'],
  ])
  expect(calls).toEqual(['DELETE /api/todos'])
  expect(title.value).toBe('Water plants')
  expect(dueDate.value).toBe('2026-03-10')
})

test('keeps all todos when clearing is cancelled', async () => {
  confirm.mockReturnValue(false)
  todos = activePinnedAndArchived()
  render(<App />)
  const clear = await screen.findByRole('button', { name: 'Clear all todos' })
  const requests = vi.mocked(fetch).mock.calls.length
  await userEvent.click(clear)

  expect(confirm).toHaveBeenCalledOnce()
  expect(vi.mocked(fetch).mock.calls.length).toBe(requests)
  expect(screen.getByText('Buy milk')).toBeTruthy()
  expect(screen.getByText('Call mum')).toBeTruthy()
  expect(screen.getByText('Pay rent')).toBeTruthy()
})

test('shows no clear button while loading or without todos', async () => {
  render(<App />)
  expect(screen.queryByRole('button', { name: 'Clear all todos' })).toBeNull()

  await screen.findByText('Nothing left to do')
  expect(screen.queryByRole('button', { name: 'Clear all todos' })).toBeNull()
})

test('shows the clear button outside the archived section when only archived todos exist', async () => {
  todos = activePinnedAndArchived().filter((t) => t.archivedAt !== null)
  render(<App />)

  const clear = await screen.findByRole('button', { name: 'Clear all todos' })
  expect(clear.closest('details')).toBeNull()
})

test('says so when clearing fails, and keeps the todos', async () => {
  todos = activePinnedAndArchived()
  render(<App />)
  const clear = await screen.findByRole('button', { name: 'Clear all todos' })
  down = true
  await userEvent.click(clear)

  expect((await screen.findByRole('alert')).textContent).toContain('DELETE /api/todos returned 502')
  expect(screen.getByText('Buy milk')).toBeTruthy()
  expect(screen.getByText('Call mum')).toBeTruthy()
  expect(screen.getByText('Pay rent')).toBeTruthy()
  expect(clear.isConnected).toBe(true)
})

const button = (name: string) => screen.getByRole('button', { name })
const pressed = (name: string) => button(name).getAttribute('aria-pressed')
const month = () => screen.getByRole('heading', { level: 2, name: /^\w+ \d{4}$/ }).textContent
const calendar = () => screen.getByRole('table', { name: month()! })
const dayOf = (cell: Element | null) => cell?.querySelector('.day')?.textContent
const titlesIn = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    .map((item) => item.querySelector('span')!.textContent)

// Fixes the date and opens the calendar once the todos are loaded. Polls only when a test advances the timers.
async function openCalendar(now: string) {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(now) })
  render(<App />)
  await screen.findByText('test api')
  await userEvent.click(button('Calendar'))
}

test('opens in the list view and switches between the views', async () => {
  const done = '2026-01-02T00:00:00Z'
  todos = [todo(1, 'Buy milk'), todo(2, 'Old', { completedAt: done, archivedAt: done })]
  render(<App />)
  const expectList = async () => {
    expect(await screen.findByRole('checkbox', { name: 'Buy milk' })).toBeTruthy()
    expect(screen.getByText('Archived (1)')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect([pressed('List'), pressed('Calendar')]).toEqual(['true', 'false'])
  }
  await expectList()

  await userEvent.click(button('Calendar'))
  expect(calendar()).toBeTruthy()
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(screen.queryByText('Archived (1)')).toBeNull()
  expect([pressed('List'), pressed('Calendar')]).toEqual(['false', 'true'])
  expect(screen.getByText('1 left to do')).toBeTruthy()
  expect(screen.getByLabelText('New todo')).toBeTruthy()
  expect(screen.getByRole('region', { name: 'People' })).toBeTruthy()
  expect(screen.getByText('test api')).toBeTruthy()

  await userEvent.click(button('List'))
  await expectList()
})

// At both times it is 10 March locally but another day in UTC.
test.each([
  ['Europe/Helsinki', '2026-03-09T22:30:00Z'],
  ['America/New_York', '2026-03-11T03:30:00Z'],
])('shows a todo only on its due date and marks the local today in %s', async (timeZone, now) => {
  vi.stubEnv('TZ', timeZone)
  todos = [
    todo(1, 'First', { dueDate: '2026-03-01' }),
    todo(2, 'Tenth', { dueDate: '2026-03-10' }),
    todo(3, 'Last', { dueDate: '2026-03-31' }),
    todo(4, 'In April', { dueDate: '2026-04-01' }),
  ]
  await openCalendar(now)

  expect(month()).toBe('March 2026')
  const lists = within(calendar()).getAllByRole('list')
  expect(lists.map((l) => [l.getAttribute('aria-label'), dayOf(l.closest('td')), titlesIn(l)])).toEqual([
    ['Due 2026-03-01', '1', ['First']],
    ['Due 2026-03-10', '10', ['Tenth']],
    ['Due 2026-03-31', '31', ['Last']],
  ])
  expect([...calendar().querySelectorAll('[aria-current="date"]')].map(dayOf)).toEqual(['10'])
})

test('leaves todos without a due date and archived todos out of the calendar', async () => {
  const done = '2026-03-09T12:00:00Z'
  todos = [
    todo(1, 'No date'),
    todo(2, 'Archived', { dueDate: '2026-03-10', completedAt: done, archivedAt: done }),
    todo(3, 'Shown', { dueDate: '2026-03-12' }),
  ]
  await openCalendar('2026-03-10T12:00:00Z')

  expect(titlesIn(calendar())).toEqual(['Shown'])
})

test('shows all todos of a day and marks only open past ones as overdue', async () => {
  const done = '2026-03-09T12:00:00Z'
  todos = [
    todo(1, 'Open yesterday', { dueDate: '2026-03-09' }),
    todo(2, 'Open today', { dueDate: '2026-03-10' }),
    todo(3, 'Done yesterday', { dueDate: '2026-03-09', completedAt: done }),
  ]
  await openCalendar('2026-03-10T12:00:00Z')

  expect(titlesIn(screen.getByRole('list', { name: 'Due 2026-03-09' }))).toEqual(['Open yesterday', 'Done yesterday'])
  expect(titlesIn(screen.getByRole('list', { name: 'Due 2026-03-10' }))).toEqual(['Open today'])
  const item = (title: string) => screen.getByText(title).closest('li')!
  expect(screen.getAllByText('Overdue').map((mark) => mark.closest('li'))).toEqual([item('Open yesterday')])
  expect(item('Done yesterday').className).toBe('done')
  expect(item('Open yesterday').className).toBe('')
  expect(within(calendar()).queryByRole('checkbox')).toBeNull()
  expect(within(calendar()).queryByRole('button')).toBeNull()
})

test('goes to the previous, next and current month', async () => {
  todos = [todo(1, 'New year', { dueDate: '2027-01-01' })]
  // On the 31st, stepping by month from today itself would skip the shorter months.
  await openCalendar('2026-12-31T12:00:00Z')
  expect(month()).toBe('December 2026')

  await userEvent.click(button('Next month'))
  expect(month()).toBe('January 2027')
  expect(screen.getByRole('list', { name: 'Due 2027-01-01' })).toBeTruthy()
  expect(calendar().querySelector('[aria-current]')).toBeNull()

  await userEvent.click(button('Previous month'))
  expect(month()).toBe('December 2026')
  await userEvent.click(button('Previous month'))
  expect(month()).toBe('November 2026')

  await userEvent.click(button('Current month'))
  expect(month()).toBe('December 2026')
  expect(dayOf(calendar().querySelector('[aria-current="date"]'))).toBe('31')
})

test.each([
  ['February 2028', '2028-02-10T12:00:00Z', 'Tue', 29],
  ['February 2027', '2027-02-10T12:00:00Z', 'Mon', 28],
  ['March 2026', '2026-03-10T12:00:00Z', 'Sun', 31],
])('lays out the days of %s', async (name, now, firstWeekday, days) => {
  await openCalendar(now)

  expect(month()).toBe(name)
  const headers = within(calendar())
    .getAllByRole('columnheader')
    .map((header) => header.textContent)
  expect(headers).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
  const [, ...weeks] = within(calendar()).getAllByRole<HTMLTableRowElement>('row')
  expect(weeks.every((week) => week.cells.length === 7)).toBe(true)
  const cells = weeks.flatMap((week) => [...week.cells].map((cell) => cell.textContent))
  expect(headers[cells.indexOf('1')]).toBe(firstWeekday)
  expect(cells.filter((text) => text !== '')).toEqual(Array.from({ length: days }, (_, i) => String(i + 1)))
})

test('shows a todo added while the calendar is open', async () => {
  await openCalendar('2026-03-10T12:00:00Z')
  fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-03-20' } })
  await userEvent.type(screen.getByLabelText('New todo'), 'Buy milk{Enter}')

  expect(titlesIn(await screen.findByRole('list', { name: 'Due 2026-03-20' }))).toEqual(['Buy milk'])
  expect(pressed('Calendar')).toBe('true')
})

test('keeps the view and month when a poll brings changes', async () => {
  await openCalendar('2026-03-10T12:00:00Z')
  await userEvent.click(button('Next month'))
  todos = [todo(1, 'From elsewhere', { dueDate: '2026-04-15' })]
  await act(() => vi.advanceTimersByTimeAsync(3000))

  expect(titlesIn(await screen.findByRole('list', { name: 'Due 2026-04-15' }))).toEqual(['From elsewhere'])
  expect(month()).toBe('April 2026')
  expect(pressed('Calendar')).toBe('true')
})

test('clears all todos from the calendar and keeps the people', async () => {
  people = [{ id: 11, name: 'Alice' }]
  todos = [todo(1, 'Buy milk', { dueDate: '2026-03-10', assigneeId: 11 })]
  await openCalendar('2026-03-10T12:00:00Z')
  expect(titlesIn(calendar())).toEqual(['Buy milk'])
  await userEvent.click(button('Clear all todos'))

  await waitFor(() => expect(screen.queryByRole('button', { name: 'Clear all todos' })).toBeNull())
  expect(screen.queryByText('Buy milk')).toBeNull()
  expect(pressed('Calendar')).toBe('true')
  expect(titlesIn(screen.getByRole('region', { name: 'People' }))).toEqual(['Alice'])
  expect(calls).toEqual(['DELETE /api/todos'])
})
