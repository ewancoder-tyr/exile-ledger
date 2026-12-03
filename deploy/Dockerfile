# Build the Angular dashboard
FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Build the .NET host
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Directory.Build.props Ledger.slnx ./
COPY src/ src/
RUN dotnet publish src/Ledger.App -c Release -o /app
RUN dotnet publish src/Ledger.Cli -c Release -o /app/cli

FROM mcr.microsoft.com/dotnet/aspnet:10.0
RUN apt-get update && apt-get install -y --no-install-recommends libgssapi-krb5-2 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app ./
COPY --from=web /web/dist/web/browser ./wwwroot
ENV ASPNETCORE_URLS=http://+:8080 Ledger__DataDir=/data/raw
EXPOSE 8080
ENTRYPOINT ["dotnet", "Ledger.App.dll"]
