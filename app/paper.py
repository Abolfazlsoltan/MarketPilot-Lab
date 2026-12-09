import os
from dataclasses import dataclass, field

@dataclass
class PaperPortfolio:
    cash: float = field(default_factory=lambda: float(os.getenv("PAPER_STARTING_CASH", "10000")))
    positions: dict = field(default_factory=dict)
    history: list = field(default_factory=list)

    def buy(self, symbol: str, price: float, amount: float):
        cost = price * amount
        if price <= 0 or amount <= 0:
            raise ValueError("Price and amount must be positive")
        if cost > self.cash:
            raise ValueError("Insufficient virtual cash")
        pos = self.positions.setdefault(symbol, {"amount": 0.0, "cost": 0.0})
        pos["amount"] += amount
        pos["cost"] += cost
        self.cash -= cost
        self.history.append({"side": "BUY", "symbol": symbol, "price": price, "amount": amount})
        return self.snapshot()

    def sell(self, symbol: str, price: float, amount: float):
        pos = self.positions.get(symbol)
        if price <= 0 or amount <= 0 or not pos or amount > pos["amount"]:
            raise ValueError("Invalid sell amount or insufficient position")
        average = pos["cost"] / pos["amount"]
        proceeds = price * amount
        realized = (price - average) * amount
        pos["amount"] -= amount
        pos["cost"] -= average * amount
        self.cash += proceeds
        if pos["amount"] < 1e-12:
            del self.positions[symbol]
        self.history.append({"side": "SELL", "symbol": symbol, "price": price, "amount": amount, "realized_pnl": realized})
        return self.snapshot()

    def snapshot(self):
        return {"cash": round(self.cash, 2), "positions": self.positions, "history": self.history[-50:]}
