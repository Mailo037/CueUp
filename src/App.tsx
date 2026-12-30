import { useEffect } from 'react'
import { t } from './copy'
import { newRoomPath } from './lib/links'
import { isChannelLink, parseMedia } from './lib/media'
import { Home } from './ui/Home'
import { Message, Room } from './ui/Room'
import { navigate, useLocation } from './ui/router'

export function App() {
  const { path, search } = useLocation()
  const room = path.match(/^\/r\/([^/]+)\/?$/)
  if (path === '/' || path === '/index.html') return <Home />
  if (room) return <Room key={room[1]} rawCode={room[1]} search={search} />
  if (path === '/share') return <ShareTarget search={search} />
  return <Message text={t.notFound} />
}

/** Phones send shared links here (see manifest share_target). */
function ShareTarget({ search }: { search: string }) {
  const q = new URLSearchParams(search)
  const found = parseMedia([q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' '))
  const channel = !!found && isChannelLink(found.media)
  const parsed = channel ? null : found
  useEffect(() => {
    if (parsed) navigate(newRoomPath(parsed), true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <Message text={parsed ? t.sharing : channel ? t.noVideoLink : t.shareNoLink} />
}
