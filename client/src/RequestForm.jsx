import { useState } from 'react';
import { api } from './api.js';
import { categories, priorities } from './request-options.js';

export default function RequestForm({ onCreated }) {
  const [formError, setFormError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [form, setForm] = useState({
    title: '',
    description: '',
    category: categories[0],
    priority: 'Medium',
  });

  async function handleCreateRequest(event) {
    event.preventDefault();
    setFormError('');
    setSuccessMessage('');
    try {
      const result = await api('/api/requests', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setForm({ title: '', description: '', category: categories[0], priority: 'Medium' });
      setSuccessMessage(`Request #${result.request.id} was submitted.`);
      onCreated();
    } catch (error) {
      setFormError(error.message);
    }
  }

  return (
    <form className="panel request-form" onSubmit={handleCreateRequest}>
      <p className="eyebrow">NEW REQUEST</p>
      <h2>Tell us what happened</h2>
      <label htmlFor="request-title">Title</label>
      <input
        id="request-title"
        maxLength={120}
        onChange={event => setForm({ ...form, title: event.target.value })}
        required
        value={form.title}
      />
      <label htmlFor="request-description">Description</label>
      <textarea
        id="request-description"
        maxLength={5000}
        onChange={event => setForm({ ...form, description: event.target.value })}
        required
        rows={5}
        value={form.description}
      />
      <div className="form-row">
        <div>
          <label htmlFor="request-category">Category</label>
          <select id="request-category" onChange={event => setForm({ ...form, category: event.target.value })} value={form.category}>
            {categories.map(category => <option key={category}>{category}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="request-priority">Priority</label>
          <select id="request-priority" onChange={event => setForm({ ...form, priority: event.target.value })} value={form.priority}>
            {priorities.map(priority => <option key={priority}>{priority}</option>)}
          </select>
        </div>
      </div>
      {formError && <p className="error" role="alert">{formError}</p>}
      {successMessage && <p className="success-message" role="status">{successMessage}</p>}
      <button className="button-primary button-wide" type="submit">Submit request</button>
      <p className="form-footnote">Title and description are checked on the server too.</p>
    </form>
  );
}
