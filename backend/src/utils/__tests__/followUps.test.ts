import { followUp, followUpIn, settleFollowUps } from '../followUps';
import logger from '../logger';

afterEach(() => jest.restoreAllMocks());

it('waits for what has started, and for what that starts in turn', async () => {
  const done: string[] = [];
  followUp((async () => {
    await new Promise((resolve) => setImmediate(resolve));
    done.push('first');
    followUp((async () => {
      await new Promise((resolve) => setImmediate(resolve));
      done.push('second');
    })(), 'failed', {});
  })(), 'failed', {});
  await settleFollowUps();
  expect(done).toEqual(['first', 'second']);
});

it('drops what has not started, and what is cancelled never runs', async () => {
  const work = jest.fn(async () => undefined);
  followUpIn(5, work, 'failed', {});
  await settleFollowUps();
  followUpIn(5, work, 'failed', {}).cancel();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(work).not.toHaveBeenCalled();
});

it('logs a failure and throws nothing', async () => {
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
  const err = new Error('gone');
  followUpIn(1, async () => { throw err; }, 'Not sent', { mapId: 'm' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await settleFollowUps();
  expect(warn).toHaveBeenCalledWith('Not sent', { err, mapId: 'm' });
});
