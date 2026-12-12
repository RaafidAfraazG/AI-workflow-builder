import { useCallback, useEffect, useRef, useState } from 'react'

interface SpeechResult {
  isFinal: boolean
  0: { transcript: string }
}

interface Recognition {
  lang: string
  interimResults: boolean
  onresult: ((event: { results: ArrayLike<SpeechResult> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}

const recognitionErrors: Record<string, string> = {
  'not-allowed': 'Microphone access was denied. Allow access in your browser or type your message.',
  'service-not-allowed': 'Your browser has blocked speech recognition. You can still type your message.',
  'audio-capture': 'No microphone is available. Check your audio settings and try again.',
  'no-speech': 'No speech was detected. Try again or type your message.',
  network: 'The browser’s speech recognition service is unavailable. Try again or type your message.',
}

const voicePreferenceKey = 'workflow-builder:voice-replies'

function getVoicePreference() {
  try {
    const saved = window.localStorage.getItem(voicePreferenceKey)
    if (saved === 'on' || saved === 'off') return saved === 'on'
  } catch {
    // Storage may be unavailable in some browser contexts.
  }
}

export function useChatVoice() {
  const speechWindow = window as SpeechWindow
  const Recognizer = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
  const canListen = !!Recognizer && window.isSecureContext
  const canSpeak = !!window.speechSynthesis && typeof SpeechSynthesisUtterance === 'function'

  const [micState, setMicState] = useState<'idle' | 'listening' | 'stopping'>('idle')
  const [interim, setInterim] = useState('')
  const [voiceError, setVoiceError] = useState('')
  const [playing, setPlaying] = useState<string | null>(null)
  // The first dictation enables replies unless the user has already chosen a preference.
  const [voiceReplies, setVoiceReplies] = useState(getVoicePreference)
  const voicePreference = useRef(voiceReplies)
  const recognition = useRef<Recognition | null>(null)
  const utterance = useRef<SpeechSynthesisUtterance | null>(null)

  const stopPlayback = useCallback(() => {
    if (utterance.current) {
      utterance.current = null
      window.speechSynthesis.cancel()
    }
    setPlaying(null)
  }, [])

  const cancelListening = useCallback(() => {
    const active = recognition.current
    recognition.current = null
    active?.abort()
    setMicState('idle')
    setInterim('')
    setVoiceError('')
  }, [])

  useEffect(() => () => {
    cancelListening()
    stopPlayback()
  }, [cancelListening, stopPlayback])

  const setReplyPreference = (enabled: boolean) => {
    voicePreference.current = enabled
    setVoiceReplies(enabled)
    try {
      window.localStorage.setItem(voicePreferenceKey, enabled ? 'on' : 'off')
    } catch {
      // The preference still applies to the open chat.
    }
    if (!enabled) stopPlayback()
  }

  const startListening = (onTranscript: (text: string) => void) => {
    if (!canListen || !Recognizer || recognition.current) return
    stopPlayback()
    setVoiceError('')
    let heardSpeech = false

    try {
      const active = new Recognizer()
      recognition.current = active
      active.lang = navigator.language
      active.interimResults = true
      active.onresult = ({ results }) => {
        if (recognition.current !== active) return
        const phrases = Array.from(results)
        const finalText = phrases.filter(result => result.isFinal)
          .map(result => result[0].transcript.trim()).join(' ').trim()
        setInterim(phrases.filter(result => !result.isFinal)
          .map(result => result[0].transcript.trim()).join(' '))
        if (finalText) {
          heardSpeech = true
          if (canSpeak && voicePreference.current === undefined) setReplyPreference(true)
          onTranscript(finalText)
        }
      }
      active.onerror = ({ error }) => {
        if (recognition.current !== active) return
        cancelListening()
        setVoiceError(recognitionErrors[error] ?? 'Dictation stopped. Try again or type your message.')
      }
      active.onend = () => {
        if (recognition.current !== active) return
        recognition.current = null
        setMicState('idle')
        setInterim('')
        if (!heardSpeech) setVoiceError(recognitionErrors['no-speech'])
      }
      setMicState('listening')
      active.start()
    } catch {
      cancelListening()
      setVoiceError('Could not start the microphone. Check permissions and try again.')
    }
  }

  const stopListening = () => {
    if (!recognition.current) return
    setMicState('stopping')
    recognition.current.stop()
  }

  const playReply = (id: string, text: string, automatic = false) => {
    if (!canSpeak || recognition.current || voicePreference.current === false
      || (automatic && !voicePreference.current)) return

    // Short utterances keep long answers playable in browsers with per-utterance limits.
    const parts = text.trim().match(/.{1,179}(?:[\s.!?。！？]|$)|.{1,180}/gsu) ?? []
    const first = parts.shift()
    if (!first) return
    stopPlayback()
    setVoiceError('')
    setPlaying(id)

    const speakPart = (part: string) => {
      const active = new SpeechSynthesisUtterance(part)
      active.lang = navigator.language
      utterance.current = active
      active.onend = () => {
        if (utterance.current !== active) return
        const next = parts.shift()
        if (next) {
          speakPart(next)
        } else {
          utterance.current = null
          setPlaying(null)
        }
      }
      const onPlaybackError = () => {
        if (utterance.current !== active) return
        stopPlayback()
        setVoiceError('Could not play the reply. Check your browser’s speech settings or try Play reply.')
      }
      active.onerror = onPlaybackError
      try {
        window.speechSynthesis.speak(active)
      } catch {
        onPlaybackError()
      }
    }
    speakPart(first)
  }

  return {
    canListen, canSpeak, micState, interim, voiceError, playing, voiceReplies,
    startListening, stopListening, cancelListening, playReply, stopPlayback, setReplyPreference,
  }
}
