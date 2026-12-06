"""Genetic Algorithm appliance schedule optimization using DEAP.

Appliance flexibility rules and tariff assumptions in this module are simulated
assumptions for a final-year demonstration; they are not a utility tariff.
"""

import random
from typing import Dict, Iterable, List, Mapping

try:
    from deap import algorithms, base, creator, tools
except ImportError as exc:
    raise ImportError("DEAP is required. Install dependencies from requirements.txt.") from exc

from ml.config import OFF_PEAK_HOURS, PEAK_HOURS, TARIFF


DEFAULT_APPLIANCES = (
    {"name": "Washing machine", "duration": 2, "power": 0.80, "window": [6, 22]},
    {"name": "Dishwasher", "duration": 2, "power": 1.20, "window": [18, 23]},
    {"name": "Water heater", "duration": 3, "power": 2.00, "window": [5, 23]},
    {"name": "EV charger", "duration": 4, "power": 3.50, "window": [0, 23]},
)


def tariff_for_hour(hour: int, tariff: Mapping[str, float] | None = None) -> float:
    """Return the tariff rate for a 24-hour clock hour."""
    rates = dict(TARIFF if tariff is None else tariff)
    if hour in PEAK_HOURS:
        return float(rates.get("peak", 10.5))
    if hour in OFF_PEAK_HOURS:
        return float(rates.get("off_peak", 5.5))
    return float(rates.get("normal", 7.5))


def _validate_appliances(appliances: Iterable[Mapping[str, object]]) -> List[Dict[str, object]]:
    """Validate appliance inputs and return normalized copies."""
    normalized: List[Dict[str, object]] = []
    for appliance in appliances:
        name = str(appliance["name"]).strip()
        duration = int(appliance["duration"])
        power = float(appliance["power"])
        window = appliance["window"]
        if not name:
            raise ValueError("Appliance name cannot be empty.")
        if duration < 1 or power <= 0:
            raise ValueError(f"Invalid duration or power for {name}.")
        if not isinstance(window, (list, tuple)) or len(window) != 2:
            raise ValueError(f"Invalid allowed window for {name}.")
        start_min, end_max = map(int, window)
        if start_min < 0 or end_max > 24 or start_min >= end_max:
            raise ValueError(f"Allowed window for {name} must be inside 0-24 hours.")
        if duration > end_max - start_min:
            raise ValueError(f"{name} cannot fit inside its allowed window.")
        normalized.append({
            "name": name,
            "duration": duration,
            "power": power,
            "window": [start_min, end_max],
        })
    if not normalized:
        raise ValueError("At least one appliance is required.")
    return normalized


def optimize_schedule(
    appliances: Iterable[Mapping[str, object]] | None = None,
    tariff: Mapping[str, float] | None = None,
    comfort_level: str = "Balanced",
    population_size: int = 80,
    generations: int = 60,
    seed: int = 42,
) -> Dict[str, object]:
    """Run the DEAP GA and return cost, schedule, and convergence history."""
    appliance_list = _validate_appliances(appliances or DEFAULT_APPLIANCES)
    random.seed(seed)

    if hasattr(creator, "FitnessMin"):
        del creator.FitnessMin
    if hasattr(creator, "Individual"):
        del creator.Individual
    creator.create("FitnessMin", base.Fitness, weights=(-1.0,))
    creator.create("Individual", list, fitness=creator.FitnessMin)

    toolbox = base.Toolbox()
    toolbox.register("start", random.randint, 0, 23)
    toolbox.register("individual", tools.initRepeat, creator.Individual,
                     lambda: random.randint(0, 23), n=len(appliance_list))
    toolbox.register("population", tools.initRepeat, list, toolbox.individual)

    def fitness(individual: List[int]) -> tuple[float]:
        total_cost = 0.0
        overlap = 0
        violation = 0
        peak_usage = 0.0
        for appliance, start_hour in zip(appliance_list, individual):
            start = int(start_hour)
            duration = int(appliance["duration"])
            power = float(appliance["power"])
            window_start, window_end = appliance["window"]
            if start < window_start or start + duration > window_end:
                violation += 1
            for hour in range(start, start + duration):
                hourly = hour % 24
                total_cost += power * tariff_for_hour(hourly, tariff)
                if hourly in PEAK_HOURS:
                    peak_usage += power
                overlap += int(hourly in PEAK_HOURS)
        comfort_penalty = {
            "Eco": 0.15,
            "Balanced": 0.05,
            "Comfort": 0.01,
        }.get(comfort_level, 0.05)
        score = total_cost + 100 * violation + 8 * overlap + peak_usage * comfort_penalty
        return (score,)

    toolbox.register("evaluate", fitness)
    def crossover(first: List[int], second: List[int]) -> tuple[List[int], List[int]]:
        """Use two-point crossover normally and cloning for a one-gene chromosome."""
        if len(first) < 2:
            return first, second
        return tools.cxTwoPoint(first, second)

    toolbox.register("mate", crossover)
    toolbox.register("mutate", tools.mutUniformInt, low=0, up=23, indpb=0.20)
    toolbox.register("select", tools.selTournament, tournsize=3)

    population = toolbox.population(n=population_size)
    convergence: List[float] = []
    for individual in population:
        individual.fitness.values = toolbox.evaluate(individual)

    for generation in range(generations):
        offspring = toolbox.select(population, len(population))
        offspring = list(map(toolbox.clone, offspring))
        for first, second in zip(offspring[::2], offspring[1::2]):
            if random.random() < 0.85:
                toolbox.mate(first, second)
                del first.fitness.values
                del second.fitness.values
        for individual in offspring:
            if random.random() < 0.20:
                toolbox.mutate(individual)
                del individual.fitness.values
        for individual in offspring:
            if not individual.fitness.values:
                individual.fitness.values = toolbox.evaluate(individual)
        population[:] = offspring
        convergence.append(float(min(individual.fitness.values[0] for individual in population)))

    best = tools.selBest(population, k=1)[0]
    schedule = []
    baseline_cost = 0.0
    optimized_cost = 0.0
    for appliance in appliance_list:
        baseline_start = min(appliance["window"][1] - appliance["duration"], max(appliance["window"][0], 18))
        duration = int(appliance["duration"])
        power = float(appliance["power"])
        baseline_cost += sum(power * tariff_for_hour((baseline_start + offset) % 24, tariff)
                             for offset in range(duration))
        optimized_start = int(best[appliance_list.index(appliance)])
        optimized_cost += sum(power * tariff_for_hour((optimized_start + offset) % 24, tariff)
                              for offset in range(duration))
        schedule.append({
            "appliance": appliance["name"],
            "start_hour": optimized_start,
            "duration": duration,
            "end_hour": (optimized_start + duration) % 24,
            "window": appliance["window"],
        })

    percent_saved = ((baseline_cost - optimized_cost) / baseline_cost * 100) if baseline_cost else 0.0
    recommendations = [
        f"Run {item['appliance']} around {item['start_hour']:02d}:00 "
        f"to reduce off-peak and peak tariff overlap."
        for item in schedule
    ]
    return {
        "best_schedule": schedule,
        "baseline_cost": round(baseline_cost, 2),
        "optimized_cost": round(optimized_cost, 2),
        "percent_saved": round(percent_saved, 2),
        "recommendations": recommendations,
        "convergence_history": [round(value, 4) for value in convergence],
    }
