import { useCallback } from 'react'
import { useSeen } from './motion.js'

// A part of the page that comes in the first time it is seen.
//   kind "fx"   the part itself fades up (the default)
//   kind "g24"  the part stays; its children come in one after another
//   d           a delay, like ".12s"
//   innerRef    a ref of the caller's own for the same element
function Fx({ as: Tag = 'div', className = '', kind = 'fx', d, innerRef, style, children, ...rest }) {
  const [watch, seen] = useSeen()
  const state = seen ? (kind === 'g24' ? ' in24 in' : ' in') : ''
  const setRef = useCallback((node) => {
    watch(node)
    if (innerRef) innerRef.current = node
  }, [watch, innerRef])
  return (
    <Tag className={`${className} ${kind}${state}`.trim()} ref={setRef} style={d ? { ...style, '--d': d } : style} {...rest}>
      {children}
    </Tag>
  )
}

export default Fx
