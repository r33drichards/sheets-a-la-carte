export const demos = {
  indirect: {
    label: 'Dynamic reference', section: '§2.2',
    description: 'Change C1 from 1 to 2. B1 stops reading A1 and starts reading A2.',
    cells: { A1:'10', A2:'20', C1:'1', B1:'=INDIRECT("A"&C1)' },
    selected: 'B1',
  },
  conditional: {
    label: 'Conditional order', section: '§3.5',
    description: 'Flip C1 between 1 and 2. The dependency between B1 and B2 reverses, but never forms a live cycle.',
    cells: { A1:'10', A2:'20', C1:'1', B1:'=IF(C1=1,B2,A2)', B2:'=IF(C1=1,A1,B1)' },
    selected: 'B1',
  },
  cutoff: {
    label: 'Early cutoff', section: '§2.3 / §5.2',
    description: 'Replace A1 with another number. B1 recalculates to the same value, so C1 can reuse its result.',
    cells: { A1:'10', B1:'=A1*0', C1:'=B1+5', D1:'=B1+10' },
    selected: 'C1',
  },
};
