import type { Meta, StoryObj } from '@storybook/react-vite';
import { Box, CheckCircle2, Copy, MousePointer2, Save, Triangle, Waypoints } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button, ColorControl, Dialog, HierarchyBreadcrumb, InspectorSection, NumericInput, PanelHeader,
  ProblemsRow, PropertyRow, RibbonGroup, Select, SplitMenuButton, Splitter, StatusItem, Tabs,
  TextInput, Toggle, ToolbarButton, Tooltip, TreeItem,
} from './components';

function Gallery({ children }: { readonly children: ReactNode }) { return <main className="cad-story-surface">{children}</main>; }
function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) { return <section className="cad-story-section"><h3>{title}</h3>{children}</section>; }

const meta = { title: 'CAD v2/Shell Components', parameters: { layout: 'centered' } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const ToolbarAndRibbonStates: Story = {
  render: () => <Gallery>
    <Section title="Toolbar button states"><div className="cad-story-grid">
      <ToolbarButton icon={<MousePointer2 size={19} />} label="Select" />
      <ToolbarButton icon={<Waypoints size={19} />} label="Connect" selected />
      <ToolbarButton icon={<Save size={19} />} label="Save" autoFocus />
      <ToolbarButton icon={<Copy size={19} />} label="Copy" disabled />
    </div></Section>
    <Section title="Ribbon groups"><div style={{ display: 'flex', height: 82, border: '1px solid var(--cad-border-color)' }}>
      <RibbonGroup label="Clipboard"><ToolbarButton icon={<Copy size={19} />} label="Copy" /><ToolbarButton icon={<Save size={19} />} label="Paste" /></RibbonGroup>
      <RibbonGroup label="Insert"><SplitMenuButton icon={<Box size={19} />} label="Symbol" /><ToolbarButton icon={<Waypoints size={19} />} label="Net" /></RibbonGroup>
    </div></Section>
  </Gallery>,
};

export const NavigationAndPanels: Story = {
  render: function NavigationStory() {
    const [tab, setTab] = useState('properties');
    return <Gallery>
      <Section title="Tabs and hierarchy"><div className="cad-story-stack">
        <Tabs ariaLabel="Inspector tabs" value={tab} onValueChange={setTab} items={[{ id: 'properties', label: 'Properties' }, { id: 'connections', label: 'Connections' }, { id: 'disabled', label: 'History', disabled: true }]} />
        <HierarchyBreadcrumb items={[{ id: 'mod_top', label: 'top' }, { id: 'inst_cpu', label: 'u_cpu' }, { id: 'inst_alu', label: 'u_alu' }]} />
      </div></Section>
      <Section title="Tree item states"><div role="tree" className="cad-story-stack">
        <TreeItem label="top" icon={<Box size={15} />} expanded badge="module" />
        <TreeItem label="u_cpu" icon={<Box size={15} />} depth={1} expanded={false} selected badge="instance" />
        <TreeItem label="disabled block" icon={<Box size={15} />} depth={1} disabled />
      </div></Section>
      <Section title="Panel structure"><div style={{ display: 'grid', gridTemplateColumns: '1fr 6px 1fr', minHeight: 210, border: '1px solid var(--cad-border-color)' }}>
        <div><PanelHeader title="Library" subtitle="12 symbols" /><div role="tree"><TreeItem label="Flip-Flops" expanded icon={<Box size={15} />} /><TreeItem label="DFF" depth={1} icon={<Box size={15} />} selected /></div></div>
        <Splitter />
        <div><PanelHeader title="Inspector" /><InspectorSection title="Transform"><PropertyRow label="X"><NumericInput aria-label="X position" defaultValue={120} unit="px" /></PropertyRow><PropertyRow label="Y"><NumericInput aria-label="Y position" defaultValue={80} unit="px" /></PropertyRow></InspectorSection></div>
      </div></Section>
    </Gallery>;
  },
};

export const PropertyEditorStates: Story = {
  render: function PropertyStory() {
    const [enabled, setEnabled] = useState(true);
    const [kind, setKind] = useState('dff');
    return <Gallery>
      <Section title="Property controls"><div style={{ maxWidth: 420 }}><InspectorSection title="Symbol">
        <PropertyRow label="Name"><TextInput aria-label="Symbol name" defaultValue="u_sync_ff0" /></PropertyRow>
        <PropertyRow label="Type"><Select ariaLabel="Symbol type" value={kind} onValueChange={setKind} options={[{ value: 'dff', label: 'D Flip-Flop' }, { value: 'mux', label: 'Multiplexer' }]} /></PropertyRow>
        <PropertyRow label="Width"><NumericInput aria-label="Symbol width" defaultValue={120} unit="px" /></PropertyRow>
        <PropertyRow label="Fill"><ColorControl label="Fill color" value="#DDEEFF" /></PropertyRow>
        <PropertyRow label="Enabled"><Toggle label="Participates in DRC" checked={enabled} onCheckedChange={setEnabled} /></PropertyRow>
      </InspectorSection></div></Section>
      <Section title="Error, read-only and disabled"><div style={{ maxWidth: 420 }}><InspectorSection title="Validation">
        <PropertyRow label="Width" error="Width must be greater than zero"><NumericInput aria-label="Invalid width" error value={0} readOnly /></PropertyRow>
        <PropertyRow label="Stable ID" readOnly><TextInput aria-label="Stable ID" value="sym_001" readOnly /></PropertyRow>
        <PropertyRow label="Locked"><TextInput aria-label="Locked inherited value" value="Inherited" disabled /></PropertyRow>
      </InspectorSection></div></Section>
    </Gallery>;
  },
};

export const StatusProblemsAndTooltip: Story = {
  render: () => <Gallery>
    <Section title="Problems"><div style={{ border: '1px solid var(--cad-border-color)' }}><PanelHeader title="Problems" subtitle="2 issues" />
      <ProblemsRow severity="error" code="PORT_ENDPOINT_MISMATCH" message="Net endpoint is detached from CLK" location="top/u_cpu" selected />
      <ProblemsRow severity="warning" code="EXCESSIVE_BENDS" message="Route has 8 bends" location="top/net_data" />
      <ProblemsRow severity="info" code="REVIEW" message="Constraint is advisory" />
    </div></Section>
    <Section title="Status and tooltip"><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <StatusItem icon={<CheckCircle2 size={13} />} label="Saved" tone="success" />
      <StatusItem label="2 warnings" tone="warning" />
      <Tooltip content="Create a deterministic orthogonal connection"><Button><Waypoints size={15} />Hover for help</Button></Tooltip>
    </div></Section>
  </Gallery>,
};

export const DialogExample: Story = {
  render: () => <Gallery><Section title="Dialog">
    <Dialog defaultOpen trigger={<Button variant="primary">Open dialog</Button>} title="Fit module to contents" description="This is an explicit layout command and cannot run during Move or Resize.">
      <div className="cad-story-stack"><PropertyRow label="Padding"><NumericInput aria-label="Fit padding" defaultValue={24} unit="px" /></PropertyRow><div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button>Cancel</Button><Button variant="primary"><Triangle size={14} />Fit module</Button></div></div>
    </Dialog>
  </Section></Gallery>,
};
