import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'

const baseUrl = process.env.APP_URL || 'http://localhost:5173'
const workflowUrl = baseUrl + '/api/workflows/'
let browser
let workflowId

async function api(path, method = 'GET', payload) {
  const response = await fetch(workflowUrl + path, {
    method,
    ...(payload && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  })
  assert.ok(response.ok, method + ' ' + path + ': ' + response.status)
  return response.json()
}

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE })
  const query = randomUUID()
  const output = randomUUID()
  // An echo workflow gives us an exact response without needing a provider key.
  const workflow = await api('', 'POST', {
    name: 'Voice browser test',
    nodes: [
      { id: query, type: 'userQuery', position: { x: 0, y: 0 }, data: { label: 'Query', config: {} } },
      { id: output, type: 'output', position: { x: 300, y: 0 }, data: { label: 'Output', config: {} } },
    ],
    edges: [{ id: randomUUID(), source: query, target: output, type: 'default' }],
  })
  workflowId = workflow.id
  await api(workflowId + '/build', 'POST')
})

after(async () => {
  try {
    if (workflowId) await api(workflowId, 'DELETE')
  } finally {
    await browser?.close()
  }
})

function installSpeechStubs({ recognitionAvailable = true, synthesisAvailable = true } = {}) {
  const speech = { recognizer: null, utterance: null, spoken: [], cancellations: 0, aborts: 0 }
  window.testSpeech = speech
  class Recognizer {
    start() { speech.recognizer = this }
    stop() {
      this.onresult({ results: [{ isFinal: true, 0: { transcript: 'café from dictation' } }] })
      this.onend()
    }
    abort() {
      speech.aborts++
      this.onend()
    }
  }
  Object.defineProperties(window, {
    SpeechRecognition: { value: undefined },
    webkitSpeechRecognition: { value: recognitionAvailable ? Recognizer : undefined },
    SpeechSynthesisUtterance: {
      value: synthesisAvailable ? class {
        constructor(text) { this.text = text }
      } : undefined,
    },
    speechSynthesis: {
      value: synthesisAvailable ? {
        speak(utterance) {
          speech.utterance = utterance
          speech.spoken.push(utterance.text)
        },
        cancel() {
          speech.cancellations++
          speech.utterance?.onerror()
          speech.utterance = null
        },
      } : undefined,
    },
  })
}

async function openChat(page) {
  await page.getByRole('button', { name: /Test Workflow/ }).click()
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await page.waitForFunction(() => document.querySelector('input[aria-label="Message"]')?.disabled === false)
  return message
}

async function latestMessages() {
  const chats = await api(workflowId + '/chats')
  return (await api(workflowId + '/chat/' + chats[0].id)).messages
}

test('dictation turns into editable text, streams through the real API, and plays back', async () => {
  const page = await browser.newPage({ viewport: { width: 430, height: 800 } })
  try {
    await page.addInitScript(installSpeechStubs)
    await page.goto(baseUrl + '/builder/' + workflowId)
    const message = await openChat(page)
    const mic = page.getByRole('button', { name: 'Start dictation' })
    await message.fill('Ask about')
    await mic.click()
    await page.evaluate(() => window.testSpeech.recognizer.onresult({
      results: [{ isFinal: false, 0: { transcript: 'café' } }],
    }))
    await page.getByRole('status').filter({ hasText: 'café' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Send message' }).isDisabled(), true)
    await page.getByRole('button', { name: 'Stop dictation' }).click()
    assert.equal(await message.inputValue(), 'Ask about café from dictation')
    assert.deepEqual(await latestMessages(), [])

    const transcript = 'Ask about café ☕'
    await message.fill(transcript)
    const streamResponse = page.waitForResponse(response =>
      response.url().endsWith('/message') && response.request().method() === 'POST')
    await page.getByRole('button', { name: 'Send message' }).click()
    assert.match((await streamResponse).headers()['content-type'], /text\/event-stream/)
    await page.getByRole('button', { name: 'Play reply' }).waitFor()
    assert.equal(await page.getByText(transcript, { exact: true }).count(), 2)
    assert.deepEqual(await page.evaluate(() => window.testSpeech.spoken), [transcript])
    assert.deepEqual((await latestMessages()).map(({ role, content }) => [role, content]),
      [['user', transcript], ['assistant', transcript]])

    await page.getByRole('button', { name: 'Mute voice replies' }).click()
    assert.equal(await page.evaluate(() => window.testSpeech.cancellations), 1)
    assert.equal(await page.getByRole('button', { name: 'Play reply' }).isDisabled(), true)
    const second = 'Typed while muted'
    await message.fill(second)
    await message.press('Enter')
    await page.getByRole('button', { name: 'Play reply' }).nth(1).waitFor()
    assert.deepEqual(await page.evaluate(() => window.testSpeech.spoken), [transcript])

    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await openChat(page)
    await page.getByRole('button', { name: 'Unmute voice replies' }).click()
    await page.getByRole('button', { name: 'Play reply' }).last().click()
    assert.deepEqual(await page.evaluate(() => window.testSpeech.spoken), [transcript, second])
    await page.getByRole('button', { name: 'Stop playback' }).click()
    assert.equal(await page.evaluate(() => window.testSpeech.cancellations), 2)

    await mic.click()
    await page.evaluate(() => window.testSpeech.recognizer.onerror({ error: 'not-allowed' }))
    await page.getByRole('alert').filter({ hasText: 'Microphone access was denied' }).waitFor()
    assert.equal(await mic.isEnabled(), true)
    await mic.click()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    assert.equal(await page.evaluate(() => window.testSpeech.aborts), 2)
  } finally {
    await page.close()
  }
})

test('typed chat still works without either speech API', async () => {
  const page = await browser.newPage()
  try {
    await page.addInitScript(installSpeechStubs, { recognitionAvailable: false, synthesisAvailable: false })
    await page.goto(baseUrl + '/builder/' + workflowId)
    const message = await openChat(page)
    assert.equal(await page.getByRole('button', { name: 'Start dictation' }).isDisabled(), true)
    await page.getByText('Spoken replies are unavailable in this browser.').waitFor()
    await message.fill('Text-only fallback')
    await message.press('Enter')
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.whitespace-pre-wrap'))
      .filter(element => element.textContent === 'Text-only fallback').length === 2)
    assert.equal(await page.getByRole('button', { name: 'Play reply' }).count(), 0)
  } finally {
    await page.close()
  }
})

test('reads fragmented SSE and keeps interrupted or failed replies silent', async () => {
  const page = await browser.newPage()
  try {
    await page.addInitScript(installSpeechStubs)
    await page.addInitScript(() => {
      const fetchOriginal = window.fetch
      window.fetch = (url, init) => {
        if (!url.endsWith('/message')) return fetchOriginal(url, init)
        const { content } = JSON.parse(init.body)
        const ending = {
          'Complete stream': 'data: [DONE]\n\n',
          'Failed stream': 'data: {"error":"Workflow failed"}\n\n',
        }[content] ?? ''
        const bytes = new TextEncoder().encode('data: {"token":"café ☕"}\r\n\r\n'
          + ending)
        return Promise.resolve(new Response(new ReadableStream({
          start(controller) {
            for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
            controller.close()
          },
        }), { headers: { 'Content-Type': 'text/event-stream' } }))
      }
    })
    await page.goto(baseUrl + '/builder/' + workflowId)
    const message = await openChat(page)
    await page.getByRole('button', { name: 'Enable voice replies' }).click()
    await message.fill('Complete stream')
    await message.press('Enter')
    await page.waitForFunction(() => window.testSpeech.spoken.length === 1)
    assert.deepEqual(await page.evaluate(() => window.testSpeech.spoken), ['café ☕'])
    for (const draft of ['Interrupted stream', 'Failed stream']) {
      await message.fill(draft)
      await message.press('Enter')
      await page.getByRole('alert').filter({ hasText: 'Could not get a complete reply' }).waitFor()
      assert.equal(await message.inputValue(), draft)
      assert.deepEqual(await page.evaluate(() => window.testSpeech.spoken), ['café ☕'])
    }
  } finally {
    await page.close()
  }
})
