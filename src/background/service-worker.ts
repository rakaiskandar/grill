chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const overlay = chrome.runtime.getURL('src/overlay/index.html')
  if (
    message?.type !== 'OVERLAY_SOURCE' ||
    sender.id !== chrome.runtime.id ||
    sender.frameId === 0 ||
    sender.url?.split('#')[0] !== overlay ||
    sender.tab?.id === undefined ||
    typeof message.token !== 'string'
  )
    return
  const tab = sender.tab
  void chrome.tabs
    .sendMessage(tab.id!, { type: 'VALIDATE_OVERLAY', token: message.token }, { frameId: 0 })
    .then(
      valid => reply(valid ? tab : null),
      () => reply(null),
    )
  return true
})
