export interface Todo {
  id: number
  title: string
  createdAt: string
  completedAt: string | null
  archivedAt: string | null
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
  create: (title: string) => request<Todo>('/api/todos', 'POST', { title }),
  setCompleted: (todo: Todo, completed: boolean) =>
    request<Todo>(`/api/todos/${todo.id}`, 'PUT', { title: todo.title, completed }),
  remove: (todo: Todo) => request<void>(`/api/todos/${todo.id}`, 'DELETE'),
  gatewayInfo: () => request<ServiceInfo>('/info'),
  apiInfo: () => request<ServiceInfo>('/api/info'),
}
