import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Todo } from './api'
import App from './App'

let todos: Todo[]
let calls: string[]
let down: boolean

const todo = (id: number, title: string, rest: Partial<Todo> = {}): Todo => ({
  id,
  title,
  createdAt: '2026-01-01T00:00:00Z',
  completedAt: null,
  archivedAt: null,
  dueDate: null,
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
  if (method === 'GET') {
    const archived = searchParams.get('archived') === 'true'
    return Promise.resolve(Response.json(todos.filter((t) => (t.archivedAt !== null) === archived)))
  }
  if (method === 'POST') {
    const created = todo(todos.length + 1, body.title, { dueDate: body.dueDate ?? null })
    todos.push(created)
    return Promise.resolve(Response.json(created, { status: 201 }))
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
  calls = []
  down = false
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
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
  expect(calls).toEqual(['POST /api/todos {"title":"Buy milk"}'])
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
  expect(calls).toEqual(['POST /api/todos {"title":"Buy milk","dueDate":"9999-12-31"}'])
})

test('shows no date for a todo added without one', async () => {
  render(<App />)
  await userEvent.type(screen.getByLabelText('New todo'), 'Buy milk')
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))

  await screen.findByRole('checkbox', { name: 'Buy milk' })
  expect(screen.queryByText(/due/i)).toBeNull()
  expect(calls).toEqual(['POST /api/todos {"title":"Buy milk"}'])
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
  expect(calls).toEqual(['PUT /api/todos/1 {"title":"Buy milk","completed":true}'])
})

test('deletes a todo', async () => {
  todos = [todo(1, 'Buy milk')]
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete Buy milk' }))

  await waitFor(() => expect(screen.queryByText('Buy milk')).toBeNull())
  expect(calls).toEqual(['DELETE /api/todos/1'])
})

test('reopens an archived todo', async () => {
  const done = '2026-01-02T00:00:00Z'
  todos = [todo(1, 'Buy milk', { completedAt: done, archivedAt: done })]
  render(<App />)
  await userEvent.click(await screen.findByText('Archived (1)'))
  await userEvent.click(screen.getByText('Reopen'))

  expect(await screen.findByRole('checkbox', { name: 'Buy milk' })).toBeTruthy()
  expect(screen.queryByText(/^Archived/)).toBeNull()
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
