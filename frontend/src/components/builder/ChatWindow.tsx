import React, { useState, useRef, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card } from '@/components/ui/card'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Send, MessageSquare, Loader2, Plus, Trash, Edit2, Mic, Square, Volume2, VolumeX } from 'lucide-react'
import type { Chat, Message } from '@/lib/types'
import useBuilderStore from '@/store/builderStore'

import { useChatVoice } from './useChatVoice'

const emptyMessages: Message[] = []

interface ChatWindowProps {
  isOpen: boolean
  onClose: () => void
  workflowId: string | null
}

const ChatWindow: React.FC<ChatWindowProps> = ({ isOpen, onClose, workflowId }) => (
  <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose() }}>
    {isOpen && workflowId && <ChatSession key={workflowId} workflowId={workflowId} />}
  </Dialog>
)

function ChatSession({ workflowId }: { workflowId: string }) {
  const [pendingMessages, setPendingMessages] = useState<Message[] | null>(null)
  const [inputValue, setInputValue] = useState('')
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null)
  const [sendError, setSendError] = useState('')
  const [editingChatId, setEditingChatId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const voice = useChatVoice()
  const streamController = useRef<AbortController | null>(null)
  const isStreaming = pendingMessages !== null
  const isListening = voice.micState !== 'idle'
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const queryClient = useQueryClient()

  const { nodes } = useBuilderStore()
  const collectionName = nodes.find((n) => n.type === 'knowledgeBase')?.data.config.collection || 'default'

  const { data: chats, isLoading: isChatsLoading } = useQuery({
    queryKey: ['chats', workflowId],
    queryFn: () => api.getChats(workflowId),
  })

  const { data: chatHistory } = useQuery({
    queryKey: ['chat', workflowId, selectedChatId],
    queryFn: () => api.getChat(workflowId, selectedChatId!),
    enabled: !!selectedChatId,
  })
  const messages = pendingMessages ?? chatHistory?.messages ?? emptyMessages

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  useEffect(() => () => streamController.current?.abort(), [])

  const selectChat = (chatId: string | null) => {
    if (chatId === selectedChatId) return
    voice.cancelListening()
    voice.stopPlayback()
    setInputValue('')
    setSendError('')
    setSelectedChatId(chatId)
  }

  const createChatMutation = useMutation({
    mutationFn: () => api.createChat(workflowId),
    onSuccess: (data: Chat) => {
      queryClient.invalidateQueries({ queryKey: ['chats', workflowId] })
      selectChat(data.id)
    },
  })

  const { status: createStatus, mutate: createChat } = createChatMutation
  useEffect(() => {
    if (selectedChatId || !chats) return
    if (chats.length) {
      setSelectedChatId(chats[0].id)
    } else if (createStatus === 'idle') {
      createChat()
    }
  }, [chats, selectedChatId, createStatus, createChat])

  const updateChatMutation = useMutation({
    mutationFn: ({ chatId, title }: { chatId: string; title: string }) => api.updateChat(workflowId, chatId, title),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['chats', workflowId] })
      setEditingChatId(null)
    },
  })

  const deleteChatMutation = useMutation({
    mutationFn: (chatId: string) => api.deleteChat(workflowId, chatId),
    onSuccess: async (_, deletedChatId) => {
      await queryClient.invalidateQueries({ queryKey: ['chats', workflowId] })
      if (selectedChatId === deletedChatId) {
        createChatMutation.reset()
        selectChat(null)
      }
    },
  })

  const handleSendMessage = async () => {
    const content = inputValue.trim()
    if (!content || !chatHistory || !selectedChatId || streamController.current || isListening) return

    const controller = new AbortController()
    streamController.current = controller
    voice.stopPlayback()
    setSendError('')
    const created_at = new Date().toISOString()
    const userMessage: Message = {
      id: 'pending-user',
      chat_id: selectedChatId,
      content,
      role: 'user',
      created_at,
    }
    const assistantMessage: Message = {
      id: 'pending-assistant',
      chat_id: selectedChatId,
      content: '',
      role: 'assistant',
      created_at,
    }
    const history = [...chatHistory.messages, userMessage]
    setPendingMessages(history)
    setInputValue('')

    try {
      const kbResults = await api.searchKnowledgeBase(content, collectionName, 5, controller.signal)
      const kbContent = kbResults.map((result) => result.content).join('\n\n')
      const prompt = kbContent
        ? 'Use the following context from your knowledge base to answer the query:\n' + kbContent + '\n\nQuestion: ' + content
        : content
      const stream = api.sendMessage(workflowId, selectedChatId, prompt, controller.signal)

      let answer = ''
      for await (const token of stream) {
        answer += token
        setPendingMessages([...history, { ...assistantMessage, content: answer }])
      }
      if (!controller.signal.aborted) {
        if (!answer.trim()) throw new Error('The workflow returned an empty reply')
        voice.playReply(assistantMessage.id, answer, true)
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        console.error('Error streaming message:', error)
        setSendError('Could not get a complete reply. Try sending the message again.')
        setInputValue(content)
      }
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['chat', workflowId, selectedChatId] })
      streamController.current = null
      if (!controller.signal.aborted) setPendingMessages(null)
    }
  }

  const startEditing = (chat: Chat, e: React.MouseEvent) => {
    e.stopPropagation()
    setEditingChatId(chat.id)
    setEditTitle(chat.title || 'New Chat')
  }

  const handleRenameSubmit = (chatId: string) => {
    if (editTitle.trim()) {
      updateChatMutation.mutate({ chatId, title: editTitle.trim() })
    } else {
      setEditingChatId(null)
    }
  }

  return (
    <DialogContent aria-describedby={undefined} className="max-w-6xl h-[800px] max-h-[95dvh] flex flex-col p-0 overflow-hidden">
      <DialogHeader className="p-4 border-b">
        <DialogTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5" />
          Chat with Your Workflow
        </DialogTitle>
      </DialogHeader>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className="w-28 sm:w-64 shrink-0 border-r bg-gray-50 flex flex-col">
          <div className="p-4 border-b">
            <Button
              onClick={() => createChatMutation.mutate()}
              className="w-full flex items-center gap-2"
              disabled={isStreaming || createChatMutation.isPending || deleteChatMutation.isPending}
            >
              {createChatMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              New Chat
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-2">
            {isChatsLoading ? (
              <div className="flex justify-center p-4">
                <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
              </div>
            ) : chats?.map((chat) => (
              <div
                key={chat.id}
                className={`group flex items-center justify-between p-2 rounded-md cursor-pointer text-sm ${selectedChatId === chat.id ? 'bg-blue-100 text-blue-900' : 'hover:bg-gray-200 text-gray-700'}`}
                onClick={() => {
                  if (!isStreaming && !deleteChatMutation.isPending) selectChat(chat.id)
                }}
              >
                {editingChatId === chat.id ? (
                  <Input
                    autoFocus
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onBlur={() => handleRenameSubmit(chat.id)}
                    onKeyDown={(e) => e.key === 'Enter' && handleRenameSubmit(chat.id)}
                    className="h-7 text-sm px-2 py-1"
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  <span className="truncate flex-1">{chat.title || 'New Chat'}</span>
                )}

                {editingChatId !== chat.id && (
                  <div className="flex gap-1 opacity-0 group-hover:opacity-100">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-gray-500 hover:text-blue-600"
                      onClick={(e) => startEditing(chat, e)}
                      title="Rename"
                    >
                      <Edit2 className="h-3 w-3" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-gray-500 hover:text-red-600"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm('Are you sure you want to delete this chat?')) {
                          deleteChatMutation.mutate(chat.id);
                        }
                      }}
                      title="Delete"
                      disabled={isStreaming || deleteChatMutation.isPending}
                    >
                      <Trash className="h-3 w-3" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Main Chat Area */}
        <div className="flex-1 min-w-0 flex flex-col bg-white">
          <div className="flex-1 overflow-y-auto space-y-4 p-4">
            {messages.length === 0 ? (
              <div className="flex items-center justify-center h-full">
                <div className="text-center">
                  <MessageSquare className="h-12 w-12 text-gray-300 mx-auto mb-3" />
                  <div className="text-gray-500 text-lg">Start a conversation</div>
                  <div className="text-gray-400 text-sm mt-1">
                    Your workflow will use the selected collection "{collectionName}" to answer queries.
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <Card
                    className={`max-w-[75%] p-4 ${
                      msg.role === 'user' ? 'bg-blue-600 text-white shadow-md' : 'bg-gray-100 border-none shadow-sm'
                    }`}
                  >
                    <div className={`text-sm leading-relaxed whitespace-pre-wrap ${msg.role === 'user' ? 'text-white' : 'text-gray-800'}`}>
                      {msg.content}
                    </div>
                    <div className={`text-xs mt-2 ${msg.role === 'user' ? 'text-blue-100' : 'text-gray-400'}`}>
                      {new Date(msg.created_at).toLocaleTimeString()}
                      {msg.role === 'assistant' && msg.id !== 'pending-assistant' && msg.content.trim() && voice.canSpeak && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="ml-2 h-7 px-2"
                          disabled={isListening || voice.voiceReplies === false}
                          onClick={() => voice.playing === msg.id ? voice.stopPlayback() : voice.playReply(msg.id, msg.content)}
                        >
                          {voice.playing === msg.id ? 'Stop reply' : 'Play reply'}
                        </Button>
                      )}
                    </div>
                  </Card>
                </div>
              ))
            )}
            {isStreaming && (
              <div className="flex justify-start">
                <Card className="bg-gray-100 border-none shadow-sm p-4">
                  <div className="flex items-center text-gray-500">
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    <span className="text-sm">Processing through workflow...</span>
                  </div>
                </Card>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <form className="p-3 sm:p-4 border-t bg-gray-50" onSubmit={(e) => {
            e.preventDefault()
            void handleSendMessage()
          }}>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={isListening ? 'destructive' : 'outline'}
                size="icon"
                className="h-12 w-10 shrink-0"
                aria-label={isListening ? 'Stop dictation' : 'Start dictation'}
                title={isListening ? 'Stop dictation' : 'Start dictation'}
                disabled={!voice.canListen || !chatHistory || isStreaming || voice.micState === 'stopping'
                  || createChatMutation.isPending || deleteChatMutation.isPending}
                onClick={() => {
                  if (isListening) {
                    voice.stopListening()
                  } else {
                    const draft = inputValue.trimEnd()
                    voice.startListening((text) => setInputValue(draft ? draft + ' ' + text : text))
                  }
                }}
              >
                {isListening ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </Button>
              <Input
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                aria-label="Message"
                placeholder="Type a message"
                disabled={isStreaming || !chatHistory || createChatMutation.isPending || deleteChatMutation.isPending}
                readOnly={isListening}
                className="flex-1 min-w-0 h-12 bg-white"
              />
              <Button
                type="submit"
                aria-label="Send message"
                disabled={!inputValue.trim() || isStreaming || isListening || !chatHistory
                  || createChatMutation.isPending || deleteChatMutation.isPending}
                size="icon"
                className="h-12 w-10 shrink-0"
              >
                {isStreaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
            {voice.canSpeak && (
              <div className="flex flex-wrap gap-2 mt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => voice.setReplyPreference(!voice.voiceReplies)}
                >
                  {voice.voiceReplies ? <Volume2 className="h-4 w-4 mr-2" /> : <VolumeX className="h-4 w-4 mr-2" />}
                  {voice.voiceReplies ? 'Mute voice replies' : voice.voiceReplies === false ? 'Unmute voice replies' : 'Enable voice replies'}
                </Button>
                {voice.playing && (
                  <Button type="button" variant="outline" size="sm" onClick={voice.stopPlayback}>
                    Stop playback
                  </Button>
                )}
              </div>
            )}
            {isListening && (
              <p role="status" className="text-sm mt-2 break-words">
                {voice.interim || (voice.micState === 'stopping' ? 'Finishing dictation…' : 'Listening…')}
              </p>
            )}
            {!voice.canListen && (
              <p className="text-xs text-gray-600 mt-2">Dictation requires a supported browser on HTTPS or localhost.</p>
            )}
            {!voice.canSpeak && (
              <p className="text-xs text-gray-600 mt-2">Spoken replies are unavailable in this browser.</p>
            )}
            {voice.voiceError && <p role="alert" className="text-sm text-red-700 mt-2">{voice.voiceError}</p>}
            {sendError && <p role="alert" className="text-sm text-red-700 mt-2">{sendError}</p>}
          </form>
        </div>
      </div>
    </DialogContent>
  )
}

export default ChatWindow
