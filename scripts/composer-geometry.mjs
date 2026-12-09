import assert from 'node:assert/strict';

export async function checkComposerActions(input, primary, cancel) {
  const field = await input.locator('xpath=ancestor::*[contains(@class,"ui-composer")][1]').boundingBox();
  const action = await primary.boundingBox();
  assert.equal(action.y - (field.y + field.height), 8, 'actions sit below the focus ring');
  assert.ok(Math.abs(action.x + action.width - field.x - field.width) < 1, 'primary action aligns with the right edge');
  if (cancel) {
    const secondary = await cancel.boundingBox();
    assert.equal(secondary.y, action.y);
    assert.ok(secondary.x >= field.x && secondary.x + secondary.width < action.x);
  }
}
