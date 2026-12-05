import { useEffect } from "react";
import { getAtlasRequestSnapshot } from "../services/atlas";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export default function useAtlasInspector({
  page,
  context,
  bootstrap,
  online,
}) {
  useEffect(() => {
    if (!LOCAL_HOSTS.has(window.location.hostname)) return;

    const inspect = () => {
      const states = (bootstrap?.states ?? []).map(({ id, name }) => ({
        id,
        name,
      }));
      const licensees = (bootstrap?.discoms ?? []).map(
        ({ id, name, state_id }) => ({
          id,
          name,
          stateId: state_id,
        }),
      );
      const coverage = bootstrap?.coverage;
      return {
        page,
        online,
        jurisdiction: {
          state: states.find((state) => state.id === context.state_id) ?? null,
          licensee:
            licensees.find(
              (entry) =>
                entry.id === context.discom_id &&
                entry.stateId === context.state_id,
            ) ?? null,
          assessmentDate: /^\d{4}-\d{2}-\d{2}$/.test(context.assessment_date)
            ? context.assessment_date
            : null,
        },
        catalogue: {
          exampleStates: coverage?.example_states,
          exampleLicensees: coverage?.example_discoms,
          exampleTariffs: coverage?.example_tariffs,
        },
        directory: { states, licensees },
        requests: getAtlasRequestSnapshot().map((request) => ({ ...request })),
      };
    };
    Object.defineProperty(window, "atlasInspect", {
      value: inspect,
      configurable: true,
    });
    return () => {
      if (window.atlasInspect === inspect) delete window.atlasInspect;
    };
  }, [bootstrap, context, online, page]);
}
