FROM python:3.12-slim
RUN useradd -m -u 1000 app
WORKDIR /home/app/workspace
COPY web/requirements.txt web/ai-requirements.txt ./web/
RUN pip install --no-cache-dir -r web/ai-requirements.txt
COPY --chown=app:app web ./web
COPY --chown=app:app rarecure ./rarecure
COPY --chown=app:app docs/examples ./docs/examples
RUN chown app:app /home/app/workspace
USER app
EXPOSE 7860
CMD ["python", "-m", "web.ai_server"]
