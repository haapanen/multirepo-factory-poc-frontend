export interface Todo {
  id: number
  title: string
  createdAt: string
  completedAt: string | null
  archivedAt: string | null
  /** A calendar day as YYYY-MM-DD. */
  dueDate: string | null
  /** The API never archives a pinned todo. */
  pinned: boolean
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
  create: (title: string, dueDate: string) =>
    request<Todo>('/api/todos', 'POST', { title, dueDate: dueDate || undefined }),
  setCompleted: (todo: Todo, completed: boolean) =>
    request<Todo>(`/api/todos/${todo.id}`, 'PUT', { title: todo.title, completed }),
  pin: (todo: Todo) => request<void>(`/api/todos/${todo.id}/pin`, 'POST'),
  unpin: (todo: Todo) => request<void>(`/api/todos/${todo.id}/unpin`, 'POST'),
  remove: (todo: Todo) => request<void>(`/api/todos/${todo.id}`, 'DELETE'),
  // Includes pinned and archived todos.
  removeAll: () => request<void>('/api/todos', 'DELETE'),
  gatewayInfo: () => request<ServiceInfo>('/info'),
  apiInfo: () => request<ServiceInfo>('/api/info'),
}
