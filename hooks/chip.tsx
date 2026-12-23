// The name under a reply, telling the hooks module when the pointer is on it.
import type { ClientModule } from 'claude-code'

type State = { isOver: boolean; isDown: boolean }

const AGAIN_MS = 60

const Chip: ClientModule<{ label: string }, State> = (props, surface) => {
  const { isOver, isDown } = surface.state ?? { isOver: false, isDown: false }
  surface.onPointer(event => {
    if (event.type === 'down') {
      if (event.button === 'left') surface.setState({ isOver: true, isDown: true })
    } else if (event.type === 'up') {
      // A region not laid out yet is 0 by 0 and says nothing of what is inside.
      const isInside = surface.columns === 0 ||
        (event.x >= 0 && event.y >= 0 && event.x < surface.columns && event.y < surface.rows)
      if (surface.state?.isDown && isInside) surface.post({ pointer: 'click' })
      surface.setState({ isOver: isInside, isDown: false })
    } else if (event.type === 'leave') {
      surface.post({ pointer: 'leave' })
      surface.setState({ isOver: false, isDown: false })
    } else if (!isDown) {
      // A move says it again: the window hides by itself when the pointer strays.
      surface.post({ pointer: 'over' })
      if (!surface.state?.isOver) surface.setState({ isOver: true, isDown: false })
      // From one name straight to the next, the leave can take this frame's one post.
      if (event.type === 'enter') {
        const stop = surface.every(AGAIN_MS, () => {
          stop()
          if (surface.state?.isOver && !surface.state.isDown) surface.post({ pointer: 'over' })
        })
      }
    }
  })
  const { Text } = surface.elements

  return <Text dimColor={!isOver} inverse={isOver} wrap="truncate-end">{props.label}</Text>
}

export default Chip
