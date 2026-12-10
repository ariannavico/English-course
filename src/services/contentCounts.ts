/**
 * Content sizes the app shell needs before any content is loaded.
 *
 * The composition root needs one number — how many exercises exist — to express
 * progress as a percentage. Importing the exercise data for it pulled the whole
 * didactic archive into the first page load, so the number is written here
 * instead. A test keeps it honest: if the data changes and this does not, the
 * test fails.
 */
export const EXERCISE_COUNT = 252;
