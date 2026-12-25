export interface Todo {
  id: number
  text: string
  createdAt: string
  completedAt: string | null
  archivedAt: string | null
  /** A calendar day as YYYY-MM-DD. */
  dueDate: string | null
  /** The API never archives a pinned todo. */
  pinned: boolean
  /** The id of a person, or null when unassigned. */
  assigneeId: number | null
}

export interface Person {
  id: number
  name: string
}

export interface ServiceInfo {
  source: string
}

async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${method} ${url} returned ${response.status}`)
  return (response.status === 204 ? undefined : await response.json()) as T
}

export const api = {
  list: (archived: boolean) => request<Todo[]>(`/api/todos?archived=${archived}`),
  // An empty due date is left out of the body: the API rejects an empty string.
  create: (text: string, dueDate: string) =>
    request<Todo>('/api/todos', 'POST', { text, dueDate: dueDate || undefined }),
  setCompleted: (todo: Todo, completed: boolean) =>
    request<Todo>(`/api/todos/${todo.id}`, 'PUT', { text: todo.text, completed }),
  pin: (todo: Todo) => request<void>(`/api/todos/${todo.id}/pin`, 'POST'),
  unpin: (todo: Todo) => request<void>(`/api/todos/${todo.id}/unpin`, 'POST'),
  remove: (todo: Todo) => request<void>(`/api/todos/${todo.id}`, 'DELETE'),
  // Includes pinned and archived todos.
  removeAll: () => request<void>('/api/todos', 'DELETE'),
  assign: (todo: Todo, personId: number) =>
    request<void>(`/api/todos/${todo.id}/assign`, 'POST', { personId }),
  unassign: (todo: Todo) => request<void>(`/api/todos/${todo.id}/unassign`, 'POST'),
  people: () => request<Person[]>('/api/people'),
  createPerson: (name: string) => request<Person>('/api/people', 'POST', { name }),
  gatewayInfo: () => request<ServiceInfo>('/info'),
  apiInfo: () => request<ServiceInfo>('/api/info'),
}
