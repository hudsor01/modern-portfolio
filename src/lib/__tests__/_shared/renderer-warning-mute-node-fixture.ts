// @vitest-environment node
import { registerMuteFormTests } from './renderer-warning-mute-forms'

// The same muting forms in the node environment (no window, no jsdom globals).
registerMuteFormTests()
