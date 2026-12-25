import { cleanup, render, screen, waitFor } from '@testing-library/react'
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
    const created = todo(todos.length + 1, body.title)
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
afterEach(cleanup)

test('adds a todo and clears the input', async () => {
  render(<App />)
  const input = screen.getByLabelText<HTMLInputElement>('New todo')
  await userEvent.type(input, 'Buy milk{Enter}')

  expect(await screen.findByRole('checkbox', { name: 'Buy milk' })).toBeTruthy()
  expect(input.value).toBe('')
  expect(calls).toEqual(['POST /api/todos {"title":"Buy milk"}'])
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

test('says so when the API cannot be reached, and keeps what was typed', async () => {
  render(<App />)
  await screen.findByText('Nothing left to do')
  down = true
  const input = screen.getByLabelText<HTMLInputElement>('New todo')
  await userEvent.type(input, 'Buy milk{Enter}')

  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the API')
  expect(input.value).toBe('Buy milk')
})
