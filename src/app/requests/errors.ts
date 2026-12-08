/** Friendly text for database error codes raised by the request workflow. */
export const REQUEST_ERRORS: Record<string, { message: string; step?: 'details' | 'questions' | 'brief' | 'files' }> = {
  request_title_required: { message: 'Please give the project a name.', step: 'details' },
  request_category_required: { message: 'Please choose the type of design work.', step: 'details' },
  request_deliverables_required: { message: 'Please tell us what you need us to deliver.', step: 'details' },
  request_purpose_required: { message: 'Please tell us how the artwork will be used.', step: 'details' },
  request_written_brief_required: { message: 'Please describe the work in a little more detail (at least a couple of sentences).', step: 'brief' },
  request_moodboard_item_required: { message: 'Please add at least one image or link to your mood board.', step: 'brief' },
  request_brief_incomplete: { message: 'Please answer the required questions about this job.', step: 'questions' },
  template_not_available: { message: 'That brief template is not available for this type of work.', step: 'questions' },
  invalid_brief_answer: { message: 'One of the answers is not in the expected format.', step: 'questions' },
  request_uploads_incomplete: { message: 'Some files are still uploading. Please wait for them to finish, or remove them.', step: 'files' },
  request_not_found: { message: 'This request could not be found.' },
  request_not_draft: { message: 'This request has already been submitted.' },
  request_not_open: { message: 'This request is no longer open.' },
  message_required: { message: 'Please write a message.' },
  not_authorised: { message: 'You do not have permission to do that.' },
};

export function requestError(code: string | undefined) {
  return REQUEST_ERRORS[code ?? ''] ?? { message: 'Something went wrong. Please try again.' };
}
