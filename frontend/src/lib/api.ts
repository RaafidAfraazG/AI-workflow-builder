import { Workflow, Chat, ChatWithMessages, Document, KnowledgeBaseSearchResult } from './types'

const API_BASE = '/api'

class ApiClient {
  async createWorkflow(workflow: Omit<Workflow, 'id' | 'created_at' | 'updated_at'>): Promise<Workflow> {
    const response = await fetch(`${API_BASE}/workflows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(workflow),
    })
    if (!response.ok) throw new Error('Failed to create workflow')
    return response.json()
  }

  // NEW: Update existing workflow
  async updateWorkflow(id: string, workflow: Omit<Workflow, 'id' | 'created_at' | 'updated_at'>): Promise<Workflow> {
    const response = await fetch(`${API_BASE}/workflows/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(workflow),
    })
    if (!response.ok) throw new Error('Failed to update workflow')
    return response.json()
  }

  async getWorkflow(id: string): Promise<Workflow> {
    const response = await fetch(`${API_BASE}/workflows/${id}`)
    if (!response.ok) throw new Error('Failed to get workflow')
    return response.json()
  }

  // NEW: Get all workflows
  async getAllWorkflows(): Promise<Workflow[]> {
    const response = await fetch(`${API_BASE}/workflows`)
    if (!response.ok) throw new Error('Failed to get workflows')
    return response.json()
  }

  // NEW: Delete workflow
  async deleteWorkflow(id: string): Promise<{ success: boolean; message: string }> {
    const response = await fetch(`${API_BASE}/workflows/${id}`, {
      method: 'DELETE',
    })
    if (!response.ok) throw new Error('Failed to delete workflow')
    return response.json()
  }

  async buildWorkflow(id: string): Promise<{ success: boolean; message: string }> {
    const response = await fetch(`${API_BASE}/workflows/${id}/build`, {
      method: 'POST',
    })
    if (!response.ok) throw new Error('Failed to build workflow')
    return response.json()
  }

  async createChat(workflowId: string, title?: string): Promise<Chat> {
    const body = title ? JSON.stringify({ workflow_id: workflowId, title }) : JSON.stringify({ workflow_id: workflowId })
    const response = await fetch(`${API_BASE}/workflows/${workflowId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })
    if (!response.ok) throw new Error('Failed to create chat')
    return response.json()
  }

  async getChats(workflowId: string): Promise<Chat[]> {
    const response = await fetch(`${API_BASE}/workflows/${workflowId}/chats`)
    if (!response.ok) throw new Error('Failed to get chats')
    return response.json()
  }

  async getChat(workflowId: string, chatId: string): Promise<ChatWithMessages> {
    const response = await fetch(`${API_BASE}/workflows/${workflowId}/chat/${chatId}`)
    if (!response.ok) throw new Error('Failed to get chat')
    return response.json()
  }

  async updateChat(workflowId: string, chatId: string, title: string): Promise<Chat> {
    const response = await fetch(`${API_BASE}/workflows/${workflowId}/chat/${chatId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    })
    if (!response.ok) throw new Error('Failed to update chat')
    return response.json()
  }

  async deleteChat(workflowId: string, chatId: string): Promise<{ success: boolean; message: string }> {
    const response = await fetch(`${API_BASE}/workflows/${workflowId}/chat/${chatId}`, {
      method: 'DELETE',
    })
    if (!response.ok) throw new Error('Failed to delete chat')
    return response.json()
  }

  async *sendMessage(workflowId: string, chatId: string, message: string, signal?: AbortSignal): AsyncGenerator<string, void, unknown> {
    const response = await fetch(`${API_BASE}/workflows/${workflowId}/chat/${chatId}/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: message }),
      signal,
    })

    if (!response.ok) throw new Error('Failed to send message')
    
    const reader = response.body?.getReader()
    const decoder = new TextDecoder()

    if (!reader) throw new Error('Chat response has no stream')

    let buffer = ''
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) throw new Error('Chat response ended before completion')

        buffer += decoder.decode(value, { stream: true })
        const events = buffer.split(/\r?\n\r?\n/)
        buffer = events.pop() ?? ''

        for (const event of events) {
          const data = event.split(/\r?\n/)
            .filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).replace(/^ /, ''))
            .join('\n')
          if (!data) continue
          if (data === '[DONE]') return

          const payload = JSON.parse(data)
          if (typeof payload.error === 'string') throw new Error(payload.error)
          if (typeof payload.token === 'string') yield payload.token
        }
      }
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
  }

  // --- Knowledge Base API ---

  async uploadDocument(file: File, collection: string = 'default'): Promise<Document> {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('collection', collection)

    const response = await fetch(`${API_BASE}/kb/upload`, {
      method: 'POST',
      body: formData,
    })
    if (!response.ok) {
      const txt = await response.text().catch(() => '')
      throw new Error(`Failed to upload document${txt ? `: ${txt}` : ''}`)
    }
    return response.json()
  }

  async ingestDocument(documentId: string): Promise<{ success: boolean; message: string }> {
    // matches: @router.post("/ingest/{document_id}")
    const response = await fetch(`${API_BASE}/kb/ingest/${documentId}`, {
      method: 'POST',
    })
    if (!response.ok) {
      const txt = await response.text().catch(() => '')
      throw new Error(`Failed to ingest document${txt ? `: ${txt}` : ''}`)
    }
    return response.json()
  }

  async deleteDocument(documentId: string): Promise<{ success: boolean; message: string }> {
    // matches: @router.delete("/{document_id}")
    const response = await fetch(`${API_BASE}/kb/${documentId}`, {
      method: 'DELETE',
    })
    if (!response.ok) {
      const txt = await response.text().catch(() => '')
      throw new Error(`Failed to delete document${txt ? `: ${txt}` : ''}`)
    }
    return response.json()
  }

  async searchKnowledgeBase(
  query: string,
  collection: string = 'default',
  topK: number = 5,
  signal?: AbortSignal
): Promise<KnowledgeBaseSearchResult[]> {
  const url = `${API_BASE}/kb/search?query=${encodeURIComponent(query)}&collection=${encodeURIComponent(
    collection
  )}&top_k=${topK}`

  const response = await fetch(url, { signal })
  if (!response.ok) {
    const txt = await response.text().catch(() => '')
    throw new Error(`Failed to search knowledge base${txt ? `: ${txt}` : ''}`)
  }

  // Map Document[] to KnowledgeBaseSearchResult[]
  const docs: Document[] = await response.json()
  const results: KnowledgeBaseSearchResult[] = docs.map(doc => ({
    ...doc,
    content: doc.filename, // or use doc.file_path or fetch extracted text if backend provides it
    metadata: {},
    score: 1, // default score; can be updated from backend if available
  }))

  return results
}


  async healthCheck(): Promise<{ status: string }> {
    const response = await fetch(`${API_BASE}/healthz`)
    if (!response.ok) throw new Error('Health check failed')
    return response.json()
  }
}

export const api = new ApiClient()
