export const demoAccounts = [
  { email: 'alex.requester@example.test', label: 'Requester · Alex Rivera' },
  { email: 'jamie.requester@example.test', label: 'Requester · Jamie Chen' },
  { email: 'morgan.agent@example.test', label: 'Agent · Morgan Lee' },
];

export const categories = ['Hardware', 'Software', 'Account & Access', 'Network', 'Other'];
export const priorities = ['Low', 'Medium', 'High'];
export const states = ['New', 'In Progress', 'On Hold', 'Resolved', 'Closed'];

export function getAvailableTransitions(state, isAgent) {
  const transitions = isAgent
    ? {
      New: ['In Progress'],
      'In Progress': ['On Hold', 'Resolved'],
      'On Hold': ['In Progress'],
      Resolved: ['Closed'],
    }
    : { Resolved: ['In Progress', 'Closed'] };
  return transitions[state] || [];
}
