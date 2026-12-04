export const categories = ['Hardware', 'Software', 'Account & Access', 'Network', 'Other'];
export const priorities = ['Low', 'Medium', 'High'];
export const states = ['New', 'In Progress', 'On Hold', 'Resolved', 'Closed'];
export const stateTransitions = {
  agent: {
    New: ['In Progress'],
    'In Progress': ['On Hold', 'Resolved'],
    'On Hold': ['In Progress'],
    Resolved: ['Closed'],
  },
  requester: {
    Resolved: ['In Progress', 'Closed'],
  },
};
