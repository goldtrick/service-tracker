export const requestSelect = `
  SELECT r.id, r.title, r.description, r.category, r.priority, r.state,
         r.created_at, r.updated_at,
         requester.id AS requester_id, requester.display_name AS requester_name,
         requester.email AS requester_email,
         agent.id AS assigned_agent_id, agent.display_name AS assigned_agent_name
  FROM requests r
  JOIN users requester ON requester.id = r.requester_id
  LEFT JOIN users agent ON agent.id = r.assigned_agent_id
`;
