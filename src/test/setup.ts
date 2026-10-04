import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
afterEach(cleanup);
Object.defineProperty(window, "scrollTo", { value: vi.fn(), writable: true });
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverMock);

HTMLElement.prototype.scrollIntoView = vi.fn();

vi.mock("../data/repository", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../data/repository")>();
  const { memoryRepository } = await import("./fixtures/repository");
  return { ...actual, apiRepository: memoryRepository() };
});
beforeEach(async () => {
  const { apiRepository } = await import("../data/repository");
  const { memoryRepository } = await import("./fixtures/repository");
  Object.assign(apiRepository, memoryRepository());
});
