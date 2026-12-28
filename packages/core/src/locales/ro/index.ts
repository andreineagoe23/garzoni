/**
 * Centralized RO locale: merge common + shared + courses + editorial + calculators + quiz.
 * Add more domain files here to keep each file small and avoid repetition.
 */
import common from "./common.json";
import shared from "./shared.json";
import courses from "./courses.json";
import editorial from "./editorial.json";
import calculators from "./calculators.json";
import moneyQuiz from "./quiz.json";

export default {
  ...common,
  shared,
  courses,
  editorial,
  calculators,
  moneyQuiz,
} as typeof common & {
  shared: typeof shared;
  courses: typeof courses;
  editorial: typeof editorial;
  calculators: typeof calculators;
  moneyQuiz: typeof moneyQuiz;
};
