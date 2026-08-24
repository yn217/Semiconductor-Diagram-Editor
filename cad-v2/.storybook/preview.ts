import type { Preview } from '@storybook/react-vite';
import '../packages/design-system/src/styles.css';

const preview: Preview = {
  parameters: {
    layout: 'centered',
    backgrounds: { default: 'workspace', values: [{ name: 'workspace', value: '#eef1f5' }] },
    a11y: { test: 'error' },
  },
};
export default preview;
